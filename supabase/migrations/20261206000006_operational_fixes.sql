create or replace function public.ensure_active_shift(p_cashier_name text default 'Staff Costa Gym')
returns public.shifts language plpgsql security definer set search_path='' as $$
declare s public.shifts;
begin
  if not private.is_active_staff() then raise exception 'Akses ditolak.'; end if;
  select * into s from public.shifts where status='open' for share;
  if not found then raise exception 'Buka shift dan isi kas awal di tab Shift terlebih dahulu.'; end if;
  return s;
end $$;
-- Cached clients can finish their old midnight timer safely.
create or replace function public.close_stale_shifts() returns integer language sql as $$ select 0 $$;
drop function private.auto_close_open_shifts();

create or replace function public.run_retention_cleanup() returns boolean
language plpgsql security definer set search_path='' set timezone='Asia/Jakarta' as $$
declare cutoff timestamptz := now()-interval '3 months';
begin
  if not private.is_active_staff() then raise exception 'Akses ditolak.'; end if;
  if not exists(select from public.settings where id=1 and
    (last_retention_cleanup_at is null or last_retention_cleanup_at<now()-interval '6 hours') for update) then return false; end if;
  perform set_config('app.bypass_tx_guard','on',true);
  delete from public.transactions where deleted_at<cutoff;
  delete from public.visits where deleted_at<cutoff;
  delete from public.ledger_entries where deleted_at<cutoff;
  delete from public.member_visits where deleted_at<cutoff;
  delete from public.deletion_requests where created_at<cutoff and status in ('approved','rejected');
  update public.settings set last_retention_cleanup_at=now() where id=1;
  return true;
end $$;

-- The signed quantity of sale adjustments tells us whether a previous void actually returned stock.
alter table public.inventory_movements add column sale_reversal boolean not null default false;
create index inventory_movements_transaction_idx on public.inventory_movements(ref_transaction_id) where ref_transaction_id is not null;
create function private.sync_voided_sale_stock() returns trigger
language plpgsql security definer set search_path='' as $$
declare item record; delta numeric; available numeric; item_name text;
begin
  for item in select item_id, sum(qty) filter(where type='sale') sold,
      coalesce(sum(qty) filter(where sale_reversal),0) returned
    from public.inventory_movements where ref_transaction_id=new.id
    group by item_id order by item_id loop
    delta := case when new.deleted_at is null then -item.returned else item.sold-item.returned end;
    if delta is null or delta=0 then continue; end if;
    select stock,name into strict available,item_name from public.inventory_items where id=item.item_id for update;
    if available+delta<0 then
      raise exception 'Stok % tidak cukup: perlu %, tersedia %. Transaksi tetap di tong sampah.',item_name,-delta,available;
    end if;
    update public.inventory_items set stock=stock+delta where id=item.item_id;
    insert into public.inventory_movements(item_id,type,qty,note,ref_transaction_id,recorded_by,recorded_by_name,sale_reversal)
    values(item.item_id,'adjustment',delta,case when delta>0 then 'Pembatalan ' else 'Pemulihan ' end||new.receipt_no,
      new.id,auth.uid(),private.lookup_staff_display_name(auth.uid()),true);
  end loop;
  return new;
end $$;
create trigger trg_voided_sale_stock after update of deleted_at on public.transactions for each row
when ((old.deleted_at is null) <> (new.deleted_at is null)) execute function private.sync_voided_sale_stock();

alter table public.members add column custom_registration boolean not null default false;
update public.members m set custom_registration=true from public.membership_periods p
where p.member_id=m.id and p.action_type='new' and p.end_date<>private.membership_end(p.start_date,p.months);

create or replace function public.create_member_atomic(p_custom_end_date timestamptz,p_name text,p_phone text,
  p_notes text default '',p_photo_url text default null,p_start_date timestamptz default now(),
  p_payment_method text default 'Tunai',p_qris_proof_url text default null,
  p_discount integer default 0,p_request_id uuid default gen_random_uuid()) returns jsonb
language plpgsql security definer set search_path='' as $$
declare args jsonb:=jsonb_build_array('member_custom',p_name,p_phone,p_notes,p_start_date,p_custom_end_date,p_payment_method,p_discount);
  tx public.transactions; result jsonb;
begin
  if p_start_date is null or p_custom_end_date is null or not isfinite(p_start_date) or not isfinite(p_custom_end_date) then
    raise exception 'Tanggal mulai dan tanggal berakhir wajib valid.';
  end if;
  if p_custom_end_date<p_start_date then raise exception 'Tanggal berakhir tidak boleh lebih awal dari tanggal mulai.'; end if;
  tx:=private.replayed_payment(p_request_id,args);
  if tx.id is not null then return private.member_receipt(tx); end if;
  result:=private.create_member_atomic(p_name,p_phone,p_notes,p_photo_url,p_start_date,p_custom_end_date,1,p_payment_method,p_qris_proof_url,p_discount);
  update public.members set custom_registration=true where id=(result#>>'{member,id}')::uuid;
  perform private.mark_payment((result#>>'{transaction,id}')::uuid,p_request_id,args);
  return jsonb_set(result,'{member,custom_registration}','true');
end $$;

-- Keep the monthly correction path, including its financial checks, in one place.
alter function public.correct_new_member_period(uuid,integer,timestamptz,timestamptz) set schema private;
revoke all on function private.correct_new_member_period(uuid,integer,timestamptz,timestamptz) from public,anon,authenticated;
create function public.correct_new_member_period(p_member_id uuid,p_months integer,p_start_date timestamptz,p_end_date timestamptz)
returns public.members language plpgsql security definer set search_path='' as $$
declare m public.members; legacy boolean;
begin
  if not private.has_permission('edit_members') then raise exception 'Izin edit member diperlukan.'; end if;
  select * into strict m from public.members where id=p_member_id for update;
  legacy:=coalesce(m.membership_history->0->>'note'='Member lama (migrasi sistem)',false);
  if not legacy and not m.custom_registration then
    return private.correct_new_member_period(p_member_id,p_months,p_start_date,p_end_date);
  end if;
  if m.created_at<=clock_timestamp()-interval '24 hours' then raise exception 'Batas koreksi 24 jam telah habis.'; end if;
  if p_start_date is null or p_end_date is null or not isfinite(p_start_date) or not isfinite(p_end_date) or p_end_date<p_start_date then
    raise exception 'Rentang tanggal tidak valid.';
  end if;
  if exists(select from public.membership_periods where member_id=m.id and action_type='renew') then
    raise exception 'Periode awal sudah diikuti perpanjangan.';
  end if;
  if not legacy then
    update public.membership_periods set start_date=p_start_date,end_date=p_end_date where member_id=m.id and action_type='new';
    if not found then raise exception 'Periode pendaftaran tidak ditemukan.'; end if;
  end if;
  update public.members set start_date=p_start_date,end_date=p_end_date,
    membership_history=jsonb_set(jsonb_set(membership_history,'{0,startDate}',to_jsonb(p_start_date)),'{0,endDate}',to_jsonb(p_end_date))
    where id=m.id returning * into m;
  return m;
end $$;
revoke all on function public.correct_new_member_period(uuid,integer,timestamptz,timestamptz) from public,anon;
grant execute on function public.correct_new_member_period(uuid,integer,timestamptz,timestamptz) to authenticated;

create or replace function public.get_public_member_card(p_card_token text) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('member_code',member_code,'card_token',card_token,'name',name,
    'start_date',start_date,'end_date',end_date,'first_start',coalesce(membership_history->0->>'startDate',start_date::text))
  from public.members where card_token=nullif(btrim(p_card_token),'')
$$;
