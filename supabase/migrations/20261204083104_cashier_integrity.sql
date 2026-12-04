-- Keep POS catalog management available to active cashiers. Operational records
-- are written by the validated RPCs, not by the authenticated table role.
revoke insert, update, delete, truncate, references, trigger on public.transactions, public.visits,
  public.member_visits, public.membership_periods, public.members, public.shifts
  from public, anon, authenticated;
grant update (name, phone, notes, photo_url) on public.members to authenticated;
alter policy members_update_staff on public.members
  using (private.has_permission('edit_members')) with check (private.has_permission('edit_members'));
revoke insert, update, delete, truncate, references, trigger on public.ledger_entries from public, anon, authenticated;
grant insert (type, title, category, amount, payment_method, notes, created_at)
  on public.ledger_entries to authenticated;
revoke delete, truncate on public.deletion_requests from public, anon, authenticated;
drop policy if exists transactions_delete_permitted on public.transactions;
drop policy if exists transactions_delete_new_member_or_retention on public.transactions;
drop policy if exists transactions_update_staff on public.transactions;
drop policy if exists visits_delete_permitted on public.visits;
drop policy if exists visits_update_staff on public.visits;
drop policy if exists ledger_delete_permitted on public.ledger_entries;
drop policy if exists ledger_update_permitted on public.ledger_entries;
drop policy if exists members_delete_permitted on public.members;
drop policy if exists member_visits_delete_permitted on public.member_visits;
drop policy if exists membership_periods_delete_permitted on public.membership_periods;
drop policy if exists membership_periods_update_permitted on public.membership_periods;
drop policy if exists shifts_update_open_or_owner on public.shifts;
drop policy if exists shifts_insert_staff on public.shifts;

create or replace function private.assign_member_defaults() returns trigger
language plpgsql security definer set search_path = '' as $$
declare digits text;
begin
  if nullif(btrim(new.member_code), '') is null then
    digits := nextval('public.member_code_seq')::text;
    new.member_code := 'CST-' || lpad(digits, greatest(3,length(digits)), '0');
  end if;
  if new.card_token is null or length(btrim(new.card_token)) < 22 then
    new.card_token := private.generate_card_token();
  end if;
  new.created_by := coalesce(new.created_by, auth.uid());
  return new;
end $$;

-- FOR SHARE is held through the sale commit; closing takes FOR UPDATE.
create or replace function public.ensure_active_shift(p_cashier_name text default 'Staff Costa Gym')
returns public.shifts language plpgsql security definer set search_path = '' as $$
declare s public.shifts;
begin
  if not private.is_active_staff() then raise exception 'Akses ditolak.'; end if;
  select * into s from public.shifts where status = 'open' for share;
  if not found then raise exception 'Buka shift dan isi kas awal di tab Shift terlebih dahulu.'; end if;
  return s;
end $$;

create or replace function public.open_cash_shift(p_opening_cash integer) returns public.shifts
language plpgsql security definer set search_path = '' as $$
declare s public.shifts;
begin
  if not private.is_active_staff() then raise exception 'Akses ditolak.'; end if;
  if p_opening_cash is null or p_opening_cash < 0 then raise exception 'Kas awal tidak valid.'; end if;
  insert into public.shifts(cashier_user_id,cashier_name,shift_label,time_range,opened_at,
                            opening_cash,expected_cash,status)
  values(auth.uid(),private.lookup_staff_display_name(auth.uid()),'Shift Harian','07:00 - 18:00',
         clock_timestamp(),p_opening_cash,p_opening_cash,'open') returning * into s;
  return s;
exception when unique_violation then raise exception 'Shift sudah dibuka. Muat ulang rekap shift.';
end $$;

create or replace function public.close_active_shift(p_shift_id uuid,p_actual_cash integer,p_notes text default '')
returns public.shifts language plpgsql security definer set search_path = '' as $$
declare s public.shifts; cash integer; qris integer; transfer integer;
begin
  if not private.is_active_staff() then raise exception 'Akses ditolak.'; end if;
  if p_actual_cash is null or p_actual_cash < 0 then raise exception 'Jumlah kas tidak valid.'; end if;
  select * into s from public.shifts where id=p_shift_id and status='open' for update;
  if not found then raise exception 'Shift sudah ditutup atau tidak ditemukan.'; end if;
  perform set_config('app.bypass_tx_guard','on',true);
  update public.transactions set shift_id=s.id where shift_id is null and deleted_at is null
    and created_at between s.opened_at and clock_timestamp();
  select coalesce(sum(total_amount) filter(where payment_method='Tunai'),0),
         coalesce(sum(total_amount) filter(where payment_method='QRIS'),0),
         coalesce(sum(total_amount) filter(where payment_method='Transfer'),0)
    into cash,qris,transfer from public.transactions where shift_id=s.id and deleted_at is null;
  update public.shifts set status='closed',closed_at=clock_timestamp(),cash_total=cash,
    qris_total=qris,transfer_total=transfer,expected_cash=s.opening_cash+cash,
    actual_cash=p_actual_cash,variance=p_actual_cash-(s.opening_cash+cash),
    cashier_user_id=auth.uid(),cashier_name=private.lookup_staff_display_name(auth.uid()),
    notes=btrim(coalesce(p_notes,'')) where id=s.id returning * into s;
  return s;
end $$;

create or replace function private.membership_end(p_start timestamptz,p_months integer) returns timestamptz
language sql immutable strict set search_path = '' as $$
  select (date_trunc('day',p_start at time zone 'Asia/Jakarta') + make_interval(months=>p_months)
          + interval '1 day -1 second') at time zone 'Asia/Jakarta'
$$;

-- Move the four discount-aware implementations behind the API. Cached clients
-- can still omit the new trailing key; older price/calculation bodies are removed.
drop function if exists public.create_walkin_atomic(text,integer,text,text);
drop function if exists public.create_pos_sale_atomic(text,text,text,jsonb);
drop function if exists public.create_member_atomic(text,text,text,text,timestamptz,timestamptz,integer,text,text);
drop function if exists public.renew_member_atomic(uuid,timestamptz,timestamptz,integer,text,text,text);
do $$
begin
  if to_regprocedure('public.create_walkin_atomic(text,integer,text,text,integer)') is not null then
    execute 'alter function public.create_walkin_atomic(text,integer,text,text,integer) set schema private';
  end if;
  if to_regprocedure('public.create_pos_sale_atomic(text,text,text,jsonb,integer)') is not null then
    execute 'alter function public.create_pos_sale_atomic(text,text,text,jsonb,integer) set schema private';
  end if;
  if to_regprocedure('public.create_member_atomic(text,text,text,text,timestamptz,timestamptz,integer,text,text,integer)') is not null then
    execute 'alter function public.create_member_atomic(text,text,text,text,timestamptz,timestamptz,integer,text,text,integer) set schema private';
  end if;
  if to_regprocedure('public.renew_member_atomic(uuid,timestamptz,timestamptz,integer,text,text,text,integer)') is not null then
    execute 'alter function public.renew_member_atomic(uuid,timestamptz,timestamptz,integer,text,text,text,integer) set schema private';
  end if;
end $$;

alter table public.transactions add column if not exists request_id uuid;
alter table public.transactions add column if not exists request_hash text;
create unique index if not exists transactions_request_id_key on public.transactions(request_id);

create or replace function private.replayed_payment(p_key uuid,p_input jsonb) returns public.transactions
language plpgsql set search_path = '' as $$
declare tx public.transactions;
begin
  if not private.is_active_staff() then raise exception 'Akses ditolak.'; end if;
  if p_key is null then raise exception 'ID pembayaran wajib diisi.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_key::text,0));
  select * into tx from public.transactions where request_id=p_key;
  if found and (tx.recorded_by is distinct from auth.uid() or
                tx.request_hash is distinct from md5(p_input::text) or tx.deleted_at is not null) then
    raise exception 'ID pembayaran sudah digunakan. Periksa riwayat transaksi.';
  end if;
  return tx;
end $$;

create or replace function private.mark_payment(p_id uuid,p_key uuid,p_input jsonb) returns void
language sql set search_path = '' as $$
  update public.transactions set request_id=p_key, request_hash=md5(p_input::text) where id=p_id
$$;

create or replace function public.create_walkin_atomic(p_visitor_name text,p_qty integer default 1,
  p_payment_method text default 'Tunai',p_qris_proof_url text default null,p_discount integer default 0,
  p_request_id uuid default gen_random_uuid()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare args jsonb := jsonb_build_array('walkin',p_visitor_name,p_qty,p_payment_method,p_discount);
  tx public.transactions; result jsonb;
begin
  tx := private.replayed_payment(p_request_id,args);
  if tx.id is not null then
    return jsonb_build_object('transaction',to_jsonb(tx),'visit',(select to_jsonb(v) from public.visits v where id=tx.visit_id));
  end if;
  result := private.create_walkin_atomic(p_visitor_name,p_qty,p_payment_method,p_qris_proof_url,p_discount);
  perform private.mark_payment((result#>>'{transaction,id}')::uuid,p_request_id,args);
  return result;
end $$;

create or replace function public.create_pos_sale_atomic(p_customer_name text default 'Pelanggan Kasir',
  p_payment_method text default 'Tunai',p_qris_proof_url text default null,p_items jsonb default '[]',
  p_discount integer default 0,p_request_id uuid default gen_random_uuid()) returns public.transactions
language plpgsql security definer set search_path = '' as $$
declare args jsonb := jsonb_build_array('pos',p_customer_name,p_payment_method,p_items,p_discount);
  tx public.transactions;
begin
  tx := private.replayed_payment(p_request_id,args);
  if tx.id is not null then return tx; end if;
  tx := private.create_pos_sale_atomic(p_customer_name,p_payment_method,p_qris_proof_url,p_items,p_discount);
  perform private.mark_payment(tx.id,p_request_id,args);
  return tx;
end $$;

create or replace function private.member_receipt(tx public.transactions) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('transaction',to_jsonb(tx),
    'member',(select to_jsonb(m) from public.members m where m.id=tx.member_id),
    'period',(select to_jsonb(p) from public.membership_periods p where p.transaction_id=tx.id))
$$;

create or replace function public.create_member_atomic(p_name text,p_phone text,p_notes text default '',
  p_photo_url text default null,p_start_date timestamptz default now(),p_end_date timestamptz default null,
  p_months integer default 1,p_payment_method text default 'Tunai',p_qris_proof_url text default null,
  p_discount integer default 0,p_request_id uuid default gen_random_uuid()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare args jsonb := jsonb_build_array('member',p_name,p_phone,p_notes,p_start_date,p_months,p_payment_method,p_discount);
  tx public.transactions; result jsonb;
begin
  tx := private.replayed_payment(p_request_id,args);
  if tx.id is not null then return private.member_receipt(tx); end if;
  if p_start_date is null or p_months is null or p_months<1 then
    raise exception 'Tanggal mulai atau durasi pendaftaran tidak valid.';
  end if;
  result := private.create_member_atomic(p_name,p_phone,p_notes,p_photo_url,p_start_date,
    private.membership_end(p_start_date,p_months),p_months,p_payment_method,p_qris_proof_url,p_discount);
  perform private.mark_payment((result#>>'{transaction,id}')::uuid,p_request_id,args);
  return result;
end $$;

create or replace function public.renew_member_atomic(p_member_id uuid,p_start_date timestamptz default now(),
  p_end_date timestamptz default null,p_months integer default 1,p_payment_method text default 'Tunai',
  p_qris_proof_url text default null,p_notes text default '',p_discount integer default 0,
  p_request_id uuid default gen_random_uuid()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare args jsonb := jsonb_build_array('renew',p_member_id,p_start_date,p_months,p_payment_method,p_notes,p_discount);
  tx public.transactions; result jsonb; m public.members; start_day date; old_end date;
begin
  tx := private.replayed_payment(p_request_id,args);
  if tx.id is not null then return private.member_receipt(tx); end if;
  select * into strict m from public.members where id=p_member_id for update;
  start_day := (p_start_date at time zone 'Asia/Jakarta')::date;
  old_end := (m.end_date at time zone 'Asia/Jakarta')::date;
  if p_months is null or p_months<1 or start_day is null or start_day < old_end then
    raise exception 'Tanggal perpanjangan tidak sesuai dengan periode terakhir. Periksa kembali data member.';
  end if;
  result := private.renew_member_atomic(p_member_id,p_start_date,private.membership_end(p_start_date,p_months),
    p_months,p_payment_method,p_qris_proof_url,p_notes,p_discount);
  perform private.mark_payment((result#>>'{transaction,id}')::uuid,p_request_id,args);
  return result || jsonb_build_object('member',(select to_jsonb(m2) from public.members m2 where id=p_member_id));
end $$;

create or replace function public.correct_new_member_period(p_member_id uuid,p_months integer,
  p_start_date timestamptz,p_end_date timestamptz) returns public.members
language plpgsql security definer set search_path = '' as $$
declare m public.members; p public.membership_periods; ends timestamptz;
  gross integer; discount integer; amount integer;
begin
  if not private.has_permission('edit_members') then raise exception 'Izin edit member diperlukan.'; end if;
  select * into strict m from public.members where id=p_member_id for update;
  if m.created_at<=clock_timestamp()-interval '24 hours' then raise exception 'Batas koreksi 24 jam telah habis.'; end if;
  if p_start_date is null or p_months is null or p_months<1 then
    raise exception 'Tanggal mulai atau durasi koreksi tidak valid.';
  end if;
  if exists(select from public.membership_periods where member_id=m.id and action_type='renew') then
    raise exception 'Periode awal sudah diikuti perpanjangan dan tidak dapat ditimpa.';
  end if;
  select * into strict p from public.membership_periods where member_id=m.id and action_type='new' for update;
  if p.transaction_id is null or not exists(select from public.transactions where id=p.transaction_id and deleted_at is null) then
    raise exception 'Transaksi pendaftaran aktif tidak ditemukan.';
  end if;
  ends := private.membership_end(p_start_date,p_months);
  gross := p_months*p.price_per_month;
  discount := least(gross,p.discount_amount);
  amount := gross-discount;
  perform set_config('app.bypass_tx_guard','on',true);
  perform set_config('app.bypass_member_guard','on',true);
  update public.membership_periods set months=p_months,start_date=p_start_date,end_date=ends,
    total_amount=amount,discount_amount=discount,notes='Koreksi oleh '||private.lookup_staff_display_name(auth.uid())
    where id=p.id;
  update public.transactions set total_amount=amount,discount_amount=discount,items=jsonb_build_array(
    jsonb_build_object('name',format('Membership Baru (%s Bulan)',p_months),'qty',p_months,'price',p.price_per_month))
    where id=p.transaction_id;
  update public.members set start_date=p_start_date,end_date=ends,membership_history=jsonb_build_array(
    jsonb_build_object('startDate',p_start_date,'endDate',ends,'months',p_months,'note','Koreksi periode awal'))
    where id=m.id returning * into m;
  return m;
end $$;

create or replace function public.delete_new_member_atomic(p_member_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.members;
begin
  if not private.has_permission('edit_members') then raise exception 'Izin edit member diperlukan.'; end if;
  select * into strict m from public.members where id=p_member_id for update;
  if m.created_at<=clock_timestamp()-interval '24 hours' then raise exception 'Batas hapus 24 jam telah habis.'; end if;
  delete from public.transactions where member_id=m.id;
  delete from public.members where id=m.id;
end $$;

create or replace function public.attach_payment_proof(p_id uuid,p_is_visit boolean,p_url text) returns void
language plpgsql security definer set search_path = '' as $$
declare tx public.transactions;
begin
  if not private.is_active_staff() then raise exception 'Akses ditolak.'; end if;
  if p_url is null or p_url !~ '^https://media-costa\.ersona\.site/media/qris/[0-9a-fA-F-]{36}\.webp$' then
    raise exception 'Bukti QRIS tidak valid.';
  end if;
  select * into strict tx from public.transactions where deleted_at is null and payment_method='QRIS'
    and case when p_is_visit then visit_id=p_id else id=p_id end for update;
  if tx.qris_proof_url is not null and tx.qris_proof_url<>p_url and not private.is_owner() then
    raise exception 'Hanya owner yang dapat mengganti bukti QRIS yang sudah tersimpan.';
  end if;
  update public.transactions set qris_proof_url=p_url where id=tx.id;
  if tx.visit_id is not null then update public.visits set qris_proof_url=p_url where id=tx.visit_id; end if;
end $$;

-- Tables that lack member_id must never resolve OLD.member_id in their trigger.
create or replace function private.guard_trash_purge() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.deleted_at < now()-interval '3 months' then return old; end if;
  if tg_table_name='transactions' then
    if exists(select from public.members where id=old.member_id and created_at>now()-interval '24 hours') then return old; end if;
  elsif tg_table_name='member_visits' then
    if not exists(select from public.members where id=old.member_id)
       or exists(select from public.members where id=old.member_id and created_at>now()-interval '24 hours') then
      return old;
    end if;
  end if;
  raise exception 'Data belum mencapai batas retensi.';
end $$;

create or replace function public.run_retention_cleanup() returns boolean
language plpgsql security definer set search_path = '' set timezone = 'Asia/Jakarta' as $$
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
  delete from public.members where end_date<now()-interval '1 year';
  update public.settings set last_retention_cleanup_at=now() where id=1;
  return true;
end $$;
revoke all on function public.touch_retention_cleanup() from public,anon,authenticated;
revoke all on function private.create_walkin_atomic(text,integer,text,text,integer),
  private.create_pos_sale_atomic(text,text,text,jsonb,integer),
  private.create_member_atomic(text,text,text,text,timestamptz,timestamptz,integer,text,text,integer),
  private.renew_member_atomic(uuid,timestamptz,timestamptz,integer,text,text,text,integer),
  private.replayed_payment(uuid,jsonb), private.mark_payment(uuid,uuid,jsonb),
  private.member_receipt(public.transactions), private.membership_end(timestamptz,integer)
  from public,anon,authenticated;
revoke all on function public.create_walkin_atomic(text,integer,text,text,integer,uuid),
  public.create_pos_sale_atomic(text,text,text,jsonb,integer,uuid),
  public.create_member_atomic(text,text,text,text,timestamptz,timestamptz,integer,text,text,integer,uuid),
  public.renew_member_atomic(uuid,timestamptz,timestamptz,integer,text,text,text,integer,uuid),
  public.delete_new_member_atomic(uuid),public.run_retention_cleanup(),public.open_cash_shift(integer),
  public.attach_payment_proof(uuid,boolean,text) from public,anon;
grant execute on function public.create_walkin_atomic(text,integer,text,text,integer,uuid),
  public.create_pos_sale_atomic(text,text,text,jsonb,integer,uuid),
  public.create_member_atomic(text,text,text,text,timestamptz,timestamptz,integer,text,text,integer,uuid),
  public.renew_member_atomic(uuid,timestamptz,timestamptz,integer,text,text,text,integer,uuid),
  public.delete_new_member_atomic(uuid),public.run_retention_cleanup(),public.open_cash_shift(integer),
  public.attach_payment_proof(uuid,boolean,text) to authenticated;
