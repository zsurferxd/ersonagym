-- Residents with a housing-complex card enter free: no transaction, no receipt.
alter table public.members add column is_free boolean not null default false;

create function public.create_free_member(
  p_id uuid, p_name text, p_phone text, p_notes text, p_photo_url text,
  p_start_date timestamptz, p_end_date timestamptz
) returns public.members
language plpgsql security definer set search_path = ''
as $$
declare
  m public.members;
  actor_id uuid := auth.uid();
  member_name text := btrim(coalesce(p_name, ''));
  member_phone text := btrim(coalesce(p_phone, ''));
  member_notes text := btrim(coalesce(p_notes, ''));
begin
  if not private.is_active_staff() then raise exception 'Akses ditolak.'; end if;
  if p_id is null or member_name = '' or member_phone = '' then
    raise exception 'Data pendaftaran, nama, dan nomor HP wajib diisi.';
  end if;
  if p_start_date is null or p_end_date is null or not isfinite(p_start_date)
     or not isfinite(p_end_date) or p_end_date < p_start_date then
    raise exception 'Rentang tanggal akses tidak valid.';
  end if;

  insert into public.members (id, member_code, card_token, name, phone, notes, photo_url,
    start_date, end_date, is_free, created_by, created_by_name)
  values (p_id, '', '', member_name, member_phone, member_notes, p_photo_url,
    p_start_date, p_end_date, true, actor_id, private.lookup_staff_display_name(actor_id))
  on conflict (id) do nothing;

  select * into strict m from public.members where id = p_id;
  -- A retried request may only reuse the row it created with the same data.
  if not m.is_free or m.created_by is distinct from actor_id
     or m.name <> member_name or m.phone <> member_phone or m.notes <> member_notes
     or m.start_date <> p_start_date or m.end_date <> p_end_date then
    raise exception 'Pendaftaran ini sudah dipakai untuk data yang berbeda.';
  end if;
  return m;
end $$;

create function public.update_free_member_access(
  p_id uuid, p_start_date timestamptz, p_end_date timestamptz
) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.has_permission('edit_members') then raise exception 'Izin edit member diperlukan.'; end if;
  perform set_config('app.bypass_member_guard', 'on', true);
  if p_start_date is null or p_end_date is null or not isfinite(p_start_date)
     or not isfinite(p_end_date) or p_end_date < p_start_date then
    raise exception 'Rentang tanggal akses tidak valid.';
  end if;
  update public.members set start_date = p_start_date, end_date = p_end_date
  where id = p_id and is_free;
  if not found then raise exception 'Member Free tidak ditemukan.'; end if;
end $$;

revoke all on function public.create_free_member(uuid,text,text,text,text,timestamptz,timestamptz),
  public.update_free_member_access(uuid,timestamptz,timestamptz) from public, anon;
grant execute on function public.create_free_member(uuid,text,text,text,text,timestamptz,timestamptz),
  public.update_free_member_access(uuid,timestamptz,timestamptz) to authenticated;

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
  if m.is_free then
    raise exception 'Member Free tidak memakai perpanjangan berbayar. Ubah masa akses di detail member.';
  end if;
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
