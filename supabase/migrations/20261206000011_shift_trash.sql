-- Owner shift deletion moves the record to the trash first.
alter table public.shifts add column if not exists deleted_at timestamptz;
alter table public.shifts add column if not exists deleted_by uuid references auth.users(id) on delete set null;
alter table public.shifts add column if not exists deleted_by_name text not null default '';
alter table public.shifts add column if not exists delete_reason text not null default '';

drop policy if exists shifts_select_staff on public.shifts;
create policy shifts_select_staff on public.shifts
  for select to authenticated
  using ((select private.is_active_staff()) and (deleted_at is null or (select private.is_owner())));

create or replace function public.delete_shift(p_shift_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_owner() then raise exception 'Hanya Owner yang dapat menghapus catatan shift.'; end if;
  update public.shifts
  set deleted_at = now(), deleted_by = (select auth.uid()),
      deleted_by_name = private.lookup_staff_display_name((select auth.uid())),
      delete_reason = 'Dihapus Owner'
  where id = p_shift_id and deleted_at is null;
  if not found then raise exception 'Catatan shift tidak ditemukan.'; end if;
end $$;

create or replace function public.restore_shift(p_shift_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_owner() then raise exception 'Akses ditolak: hanya Owner yang dapat memulihkan catatan shift.'; end if;
  update public.shifts
  set deleted_at = null, deleted_by = null, deleted_by_name = '', delete_reason = ''
  where id = p_shift_id and deleted_at is not null;
  if not found then raise exception 'Catatan shift di tong sampah tidak ditemukan.'; end if;
end $$;

revoke execute on function public.restore_shift(uuid) from public, anon;
grant execute on function public.restore_shift(uuid) to authenticated;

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
    where deleted_at is null and status = 'closed' and opened_at < v_end and closed_at > v_start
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
  delete from public.shifts where deleted_at<cutoff;
  delete from public.deletion_requests where created_at<cutoff and status in ('approved','rejected');
  update public.settings set last_retention_cleanup_at=now() where id=1;
  return true;
end $$;
