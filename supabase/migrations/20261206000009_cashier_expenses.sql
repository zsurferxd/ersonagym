-- Cashier expenses are recorded from the cashier tab and stay separate from
-- the owner ledger. Cash expenses are deducted from the shift drawer.
create table public.cashier_expenses (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) > 0),
  amount integer not null check (amount > 0),
  payment_method text not null check (payment_method in ('Tunai', 'QRIS', 'Transfer')),
  notes text not null default '',
  recorded_by uuid references auth.users(id) on delete set null,
  recorded_by_name text not null default '',
  created_at timestamptz not null default now()
);

create index cashier_expenses_created_at_idx on public.cashier_expenses (created_at desc);

alter table public.cashier_expenses enable row level security;
create policy cashier_expenses_select_staff on public.cashier_expenses
  for select to authenticated using (private.is_active_staff());
grant select on public.cashier_expenses to authenticated;

create or replace function public.create_cashier_expense(
  p_title text,
  p_amount integer,
  p_payment_method text,
  p_notes text default ''
) returns public.cashier_expenses
language plpgsql security definer set search_path = '' as $$
declare e public.cashier_expenses;
begin
  if not private.is_active_staff() then raise exception 'Akses ditolak.'; end if;
  if nullif(btrim(p_title), '') is null then raise exception 'Keterangan pengeluaran wajib diisi.'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Nominal pengeluaran tidak valid.'; end if;
  if p_payment_method not in ('Tunai', 'QRIS', 'Transfer') then
    raise exception 'Metode pembayaran pengeluaran tidak valid.';
  end if;

  insert into public.cashier_expenses(title, amount, payment_method, notes, recorded_by, recorded_by_name)
  values (btrim(p_title), p_amount, p_payment_method, btrim(coalesce(p_notes, '')),
    (select auth.uid()), private.lookup_staff_display_name((select auth.uid())))
  returning * into e;
  return e;
end $$;

revoke execute on function public.create_cashier_expense(text, integer, text, text) from public, anon;
grant execute on function public.create_cashier_expense(text, integer, text, text) to authenticated;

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
  v_expense integer := 0;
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

  select coalesce(sum(amount), 0)::integer into v_expense
  from public.cashier_expenses
  where payment_method = 'Tunai' and created_at >= v_start and created_at < v_end;

  v_expected := p_opening_cash + v_cash - v_expense;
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
