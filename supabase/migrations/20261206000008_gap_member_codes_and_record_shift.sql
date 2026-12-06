-- Member codes reuse the smallest number freed by a deleted member.
create or replace function private.assign_member_defaults() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_num integer;
begin
  if nullif(btrim(new.member_code), '') is null then
    perform pg_advisory_xact_lock(hashtext('costagym_member_code'));
    select g.n into v_num
    from generate_series(1, (
      select coalesce(max(substring(member_code from '[0-9]+$')::int), 0) + 1
      from public.members
    )) as g(n)
    where not exists (
      select from public.members m
      where m.member_code = 'CST-' || lpad(g.n::text, 3, '0')
    )
    order by g.n
    limit 1;
    new.member_code := 'CST-' || lpad(v_num::text, 3, '0');
  end if;
  if new.card_token is null or length(btrim(new.card_token)) < 22 then
    new.card_token := private.generate_card_token();
  end if;
  new.created_by := coalesce(new.created_by, auth.uid());
  return new;
end $$;

-- Transactions no longer belong to an open shift. Shift records are written
-- afterwards for a chosen date and time range.
create or replace function public.ensure_active_shift(p_cashier_name text default 'Staff Costa Gym')
returns public.shifts language plpgsql security definer set search_path = '' as $$
declare s public.shifts;
begin
  return s;
end $$;

create or replace function public.record_shift(
  p_date date,
  p_start_time time,
  p_end_time time,
  p_opening_cash integer,
  p_actual_cash integer,
  p_notes text default ''
) returns public.shifts
language plpgsql security definer set search_path = '' as $$
declare
  s public.shifts;
  v_start timestamptz;
  v_end timestamptz;
  v_cash integer := 0;
  v_qris integer := 0;
  v_transfer integer := 0;
  v_expected integer;
  v_uid uuid := (select auth.uid());
  v_name text;
begin
  if not private.is_active_staff() then raise exception 'Akses ditolak.'; end if;
  if p_date is null or p_start_time is null or p_end_time is null or p_start_time >= p_end_time then
    raise exception 'Tanggal dan jam shift tidak valid.';
  end if;
  if p_opening_cash is null or p_opening_cash < 0 or p_actual_cash is null or p_actual_cash < 0 then
    raise exception 'Tunai awal dan tunai saat ini harus diisi.';
  end if;

  v_start := (p_date + p_start_time) at time zone 'Asia/Jakarta';
  v_end := (p_date + p_end_time) at time zone 'Asia/Jakarta';

  if exists (
    select from public.shifts
    where status = 'closed' and opened_at < v_end and closed_at > v_start
  ) then
    raise exception 'Sudah ada catatan shift pada rentang jam tersebut.';
  end if;

  select coalesce(sum(case when payment_method = 'Tunai' then total_amount else 0 end), 0)::integer,
         coalesce(sum(case when payment_method = 'QRIS' then total_amount else 0 end), 0)::integer,
         coalesce(sum(case when payment_method = 'Transfer' then total_amount else 0 end), 0)::integer
  into v_cash, v_qris, v_transfer
  from public.transactions
  where deleted_at is null and created_at >= v_start and created_at < v_end;

  v_expected := p_opening_cash + v_cash;
  select pr.full_name into v_name from public.profiles pr where pr.id = v_uid limit 1;

  insert into public.shifts(
    cashier_user_id, cashier_name, shift_label, time_range,
    opened_at, closed_at, opening_cash, cash_total, qris_total,
    transfer_total, expected_cash, actual_cash, variance, notes, status
  ) values (
    v_uid, coalesce(nullif(btrim(v_name), ''), 'Staff Costa Gym'), 'Shift Harian',
    to_char(p_start_time, 'HH24:MI') || ' - ' || to_char(p_end_time, 'HH24:MI'),
    v_start, v_end, p_opening_cash, v_cash, v_qris, v_transfer,
    v_expected, p_actual_cash, p_actual_cash - v_expected, btrim(coalesce(p_notes, '')), 'closed'
  ) returning * into s;
  return s;
end $$;

revoke execute on function public.open_cash_shift(integer) from public, anon, authenticated;
revoke execute on function public.close_active_shift(uuid, integer, text) from public, anon, authenticated;
revoke execute on function public.record_shift(date, time, time, integer, integer, text) from public, anon;
grant execute on function public.record_shift(date, time, time, integer, integer, text) to authenticated;
