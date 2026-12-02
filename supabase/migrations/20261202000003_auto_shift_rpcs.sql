-- Continuous 07:00-18:00 Auto-Shift RPCs (zero manual shift open needed)

create or replace function public.ensure_active_shift(
  p_cashier_name text default 'Staff Costa Gym'
)
returns public.shifts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shift public.shifts%rowtype;
  v_last_closed timestamptz;
  v_since timestamptz;
  v_uid uuid := (select auth.uid());
  v_name text;
begin
  if not (select private.is_active_staff()) then
    raise exception 'Akses ditolak: akun staf tidak aktif atau belum login.';
  end if;

  select *
  into v_shift
  from public.shifts s
  where s.status = 'open'
  order by s.opened_at desc
  limit 1;

  if found then
    return v_shift;
  end if;

  perform pg_advisory_xact_lock(hashtext('costagym_active_shift'));

  select *
  into v_shift
  from public.shifts s
  where s.status = 'open'
  order by s.opened_at desc
  limit 1;

  if found then
    return v_shift;
  end if;

  select max(s.closed_at)
  into v_last_closed
  from public.shifts s
  where s.status = 'closed';

  v_since := coalesce(v_last_closed, now());

  select pr.full_name
  into v_name
  from public.profiles pr
  where pr.id = v_uid
  limit 1;

  insert into public.shifts (
    cashier_user_id,
    cashier_name,
    shift_label,
    time_range,
    opened_at,
    opening_cash,
    expected_cash,
    notes,
    status
  )
  values (
    v_uid,
    coalesce(nullif(btrim(v_name), ''), nullif(btrim(p_cashier_name), ''), 'Staff Costa Gym'),
    'Shift Harian',
    '07:00 - 18:00',
    v_since,
    0,
    0,
    '',
    'open'
  )
  returning * into v_shift;

  update public.transactions
  set shift_id = v_shift.id
  where shift_id is null
    and created_at >= v_since;

  update public.visits
  set shift_id = v_shift.id
  where shift_id is null
    and visited_at >= v_since;

  return v_shift;
end;
$$;

revoke execute on function public.ensure_active_shift(text) from public, anon;
grant execute on function public.ensure_active_shift(text) to authenticated;

create or replace function public.close_active_shift(
  p_shift_id uuid,
  p_actual_cash integer,
  p_notes text default ''
)
returns public.shifts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shift public.shifts%rowtype;
  v_cash integer := 0;
  v_qris integer := 0;
  v_transfer integer := 0;
  v_expected integer := 0;
  v_actual integer := greatest(0, coalesce(p_actual_cash, 0));
  v_now timestamptz := now();
  v_uid uuid := (select auth.uid());
  v_closer_name text;
begin
  if not (select private.is_active_staff()) then
    raise exception 'Akses ditolak: akun staf tidak aktif atau belum login.';
  end if;

  select *
  into v_shift
  from public.shifts s
  where s.id = p_shift_id
    and s.status = 'open'
  for update;

  if not found then
    raise exception 'Shift aktif tidak ditemukan atau sudah ditutup.';
  end if;

  select pr.full_name
  into v_closer_name
  from public.profiles pr
  where pr.id = v_uid
  limit 1;

  -- Attach any stray unassigned transactions created since this shift started
  update public.transactions
  set shift_id = v_shift.id
  where shift_id is null
    and created_at >= v_shift.opened_at
    and created_at <= v_now;

  select
    coalesce(sum(case when t.payment_method = 'Tunai' then t.total_amount else 0 end), 0)::integer,
    coalesce(sum(case when t.payment_method = 'QRIS' then t.total_amount else 0 end), 0)::integer,
    coalesce(sum(case when t.payment_method = 'Transfer' then t.total_amount else 0 end), 0)::integer
  into v_cash, v_qris, v_transfer
  from public.transactions t
  where t.shift_id = v_shift.id;

  v_expected := v_shift.opening_cash + v_cash;

  update public.shifts
  set
    cashier_user_id = coalesce(v_uid, v_shift.cashier_user_id),
    cashier_name = coalesce(nullif(btrim(v_closer_name), ''), v_shift.cashier_name),
    closed_at = v_now,
    cash_total = v_cash,
    qris_total = v_qris,
    transfer_total = v_transfer,
    expected_cash = v_expected,
    actual_cash = v_actual,
    variance = v_actual - v_expected,
    notes = btrim(coalesce(p_notes, '')),
    status = 'closed'
  where id = v_shift.id
  returning * into v_shift;

  -- Immediately open the next continuous shift starting from v_now
  insert into public.shifts (
    cashier_user_id,
    cashier_name,
    shift_label,
    time_range,
    opened_at,
    opening_cash,
    expected_cash,
    notes,
    status
  )
  values (
    v_uid,
    coalesce(nullif(btrim(v_closer_name), ''), 'Staff Costa Gym'),
    'Shift Harian',
    '07:00 - 18:00',
    v_now,
    0,
    0,
    '',
    'open'
  );

  return v_shift;
end;
$$;
