-- 1) Payment proofs: up to 3 photos, allowed for QRIS and Transfer.
-- 2) Shifts: auto-close any shift still open after midnight (Asia/Jakarta).

create or replace function private.is_valid_payment_proofs(p_urls text)
returns boolean
language sql immutable set search_path = ''
as $$
  select p_urls is not null
    and btrim(p_urls) <> ''
    and array_length(string_to_array(btrim(p_urls), E'\n'), 1) between 1 and 3
    and not exists (
      select 1
      from unnest(string_to_array(btrim(p_urls), E'\n')) as u(url)
      where btrim(url) !~ '^https://media-costa\.ersona\.site/media/qris/[0-9a-fA-F-]{36}\.webp$'
    );
$$;

revoke all on function private.is_valid_payment_proofs(text) from public, anon, authenticated;

-- Patch the four payment functions in place: allow Transfer proofs and validate
-- every newline-separated URL (1 to 3). Fails loudly if a body changed shape.
do $$
declare
  f text;
  v_name text;
begin
  foreach v_name in array array[
    'private.create_walkin_atomic',
    'private.create_pos_sale_atomic',
    'private.create_member_atomic',
    'private.renew_member_atomic'
  ]
  loop
    select pg_get_functiondef(p.oid) into f
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname || '.' || p.proname = v_name
    limit 1;

    if f is null then
      raise exception 'Fungsi % tidak ditemukan.', v_name;
    end if;
    if strpos(f, 'when p_payment_method = ''QRIS'' then') = 0
       or strpos(f, 'if v_qris_url is not null and v_qris_url !~* ''^https://'' then') = 0 then
      raise exception 'Badan fungsi % berbeda dari yang diharapkan.', v_name;
    end if;

    f := replace(
      f,
      'when p_payment_method = ''QRIS'' then',
      'when p_payment_method in (''QRIS'', ''Transfer'') then'
    );
    f := replace(
      f,
      'if v_qris_url is not null and v_qris_url !~* ''^https://'' then',
      'if v_qris_url is not null and not private.is_valid_payment_proofs(v_qris_url) then'
    );
    f := replace(f, 'URL bukti QRIS tidak valid.', 'URL bukti pembayaran tidak valid.');
    execute f;
  end loop;
end $$;

create or replace function public.attach_payment_proof(p_id uuid, p_is_visit boolean, p_url text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare tx public.transactions;
begin
  if not private.is_active_staff() then raise exception 'Akses ditolak.'; end if;
  if p_url is null or not private.is_valid_payment_proofs(p_url) then
    raise exception 'Bukti pembayaran tidak valid.';
  end if;
  select * into strict tx from public.transactions
    where deleted_at is null and payment_method in ('QRIS', 'Transfer')
      and case when p_is_visit then visit_id = p_id else id = p_id end
    for update;
  if tx.qris_proof_url is not null and tx.qris_proof_url <> p_url and not private.is_owner() then
    raise exception 'Hanya owner yang dapat mengganti bukti yang sudah tersimpan.';
  end if;
  update public.transactions set qris_proof_url = p_url where id = tx.id;
  if tx.visit_id is not null then
    update public.visits set qris_proof_url = p_url where id = tx.visit_id;
  end if;
end $$;

-- Close shifts left open from an earlier WIB day at their expected cash.
create or replace function private.auto_close_open_shifts()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  s public.shifts%rowtype;
  v_cash integer;
  v_qris integer;
  v_transfer integer;
  v_closed integer := 0;
begin
  for s in
    select * from public.shifts
    where status = 'open'
      and (opened_at at time zone 'Asia/Jakarta')::date
          < (now() at time zone 'Asia/Jakarta')::date
    for update
  loop
    perform set_config('app.bypass_tx_guard', 'on', true);
    update public.transactions set shift_id = s.id
      where shift_id is null and deleted_at is null and created_at >= s.opened_at;
    select
      coalesce(sum(total_amount) filter (where payment_method = 'Tunai'), 0),
      coalesce(sum(total_amount) filter (where payment_method = 'QRIS'), 0),
      coalesce(sum(total_amount) filter (where payment_method = 'Transfer'), 0)
      into v_cash, v_qris, v_transfer
      from public.transactions
      where shift_id = s.id and deleted_at is null;
    update public.shifts set
      status = 'closed',
      closed_at = clock_timestamp(),
      cash_total = v_cash,
      qris_total = v_qris,
      transfer_total = v_transfer,
      expected_cash = s.opening_cash + v_cash,
      actual_cash = s.opening_cash + v_cash,
      variance = 0,
      notes = btrim(coalesce(s.notes, '') || ' Ditutup otomatis pada 00:00 WIB.')
      where id = s.id;
    v_closed := v_closed + 1;
  end loop;
  return v_closed;
end $$;

revoke all on function private.auto_close_open_shifts() from public, anon, authenticated;

create or replace function public.ensure_active_shift(p_cashier_name text default 'Staff Costa Gym')
returns shifts
language plpgsql security definer set search_path = ''
as $$
declare s public.shifts;
begin
  if not private.is_active_staff() then raise exception 'Akses ditolak.'; end if;
  perform private.auto_close_open_shifts();
  select * into s from public.shifts where status = 'open' for share;
  if not found then raise exception 'Buka shift dan isi kas awal di tab Shift terlebih dahulu.'; end if;
  return s;
end $$;

create or replace function public.close_stale_shifts()
returns integer
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_active_staff() then raise exception 'Akses ditolak.'; end if;
  return private.auto_close_open_shifts();
end $$;

grant execute on function public.close_stale_shifts() to authenticated;
