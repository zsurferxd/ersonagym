-- Costa Gym Feature Expansion (Part 1: Schema, Tables, Policies, Attribution & Retention Triggers)
-- 1. Settings extensions: editable WA receipt template + retention cleanup timestamp
alter table public.settings
  add column if not exists wa_receipt_template text not null default E'*COSTA GYM - Struk Digital*\nNo: {no_struk}\nTanggal: {tanggal}\nPelanggan: {nama}\nKategori: {kategori}\n\n{rincian}\n\n*Total: {total}*\nMetode: {metode}\n{link_kartu}\n\nTerima kasih telah berolahraga di Costa Gym.';

alter table public.settings
  add column if not exists last_retention_cleanup_at timestamptz;

-- 2. Attribution & Soft-delete columns
alter table public.members
  add column if not exists created_by_name text not null default '';

alter table public.member_visits
  add column if not exists recorded_by_name text not null default '',
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references auth.users(id) on delete set null,
  add column if not exists deleted_by_name text not null default '',
  add column if not exists delete_reason text not null default '';

alter table public.visits
  add column if not exists recorded_by_name text not null default '',
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references auth.users(id) on delete set null,
  add column if not exists deleted_by_name text not null default '',
  add column if not exists delete_reason text not null default '';

alter table public.transactions
  add column if not exists visit_id uuid references public.visits(id) on delete set null,
  add column if not exists recorded_by_name text not null default '',
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references auth.users(id) on delete set null,
  add column if not exists deleted_by_name text not null default '',
  add column if not exists delete_reason text not null default '';

alter table public.ledger_entries
  add column if not exists recorded_by_name text not null default '',
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references auth.users(id) on delete set null,
  add column if not exists deleted_by_name text not null default '',
  add column if not exists delete_reason text not null default '';

create index if not exists idx_visits_deleted_at on public.visits (deleted_at);
create index if not exists idx_transactions_deleted_at on public.transactions (deleted_at);
create index if not exists idx_transactions_visit_id on public.transactions (visit_id);
create index if not exists idx_ledger_entries_deleted_at on public.ledger_entries (deleted_at);
create index if not exists idx_member_visits_deleted_at on public.member_visits (deleted_at);

-- 3. Normalized membership_periods table (separate records per registration / renewal / <24h correction)
create table if not exists public.membership_periods (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  action_type text not null default 'new' check (action_type in ('new', 'renew', 'correction')),
  months integer not null default 1 check (months > 0),
  start_date timestamptz not null,
  end_date timestamptz not null,
  price_per_month integer not null default 175000 check (price_per_month >= 0),
  total_amount integer not null default 0 check (total_amount >= 0),
  payment_method text not null default 'Tunai' check (payment_method in ('Tunai', 'QRIS', 'Transfer')),
  transaction_id uuid references public.transactions(id) on delete set null,
  recorded_by uuid references auth.users(id) on delete set null,
  recorded_by_name text not null default '',
  notes text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_membership_periods_member_created
  on public.membership_periods (member_id, created_at desc);
create index if not exists idx_membership_periods_tx
  on public.membership_periods (transaction_id);
create index if not exists idx_membership_periods_recorded_by
  on public.membership_periods (recorded_by);

alter table public.membership_periods enable row level security;

create policy membership_periods_select_staff on public.membership_periods
  for select to authenticated
  using ((select private.is_active_staff()));

create policy membership_periods_insert_staff on public.membership_periods
  for insert to authenticated
  with check ((select private.is_active_staff()));

create policy membership_periods_update_permitted on public.membership_periods
  for update to authenticated
  using ((select private.has_permission('edit_members')))
  with check ((select private.has_permission('edit_members')));

create policy membership_periods_delete_permitted on public.membership_periods
  for delete to authenticated
  using ((select private.has_permission('edit_members')));

-- 4. Staff Deletion Requests Table
create table if not exists public.deletion_requests (
  id uuid primary key default gen_random_uuid(),
  target_type text not null check (target_type in ('visit', 'transaction')),
  target_id uuid not null,
  target_summary text not null,
  target_amount integer not null default 0,
  reason text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_by uuid references auth.users(id) on delete set null,
  requested_by_name text not null default '',
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_by_name text,
  review_notes text not null default '',
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_deletion_requests_status_created
  on public.deletion_requests (status, created_at desc);
create index if not exists idx_deletion_requests_requested_by
  on public.deletion_requests (requested_by);

alter table public.deletion_requests enable row level security;

create policy deletion_requests_select_staff on public.deletion_requests
  for select to authenticated
  using ((select private.is_active_staff()));

create policy deletion_requests_insert_staff on public.deletion_requests
  for insert to authenticated
  with check ((select private.is_active_staff()) and status = 'pending');

create policy deletion_requests_update_owner on public.deletion_requests
  for update to authenticated
  using ((select private.is_owner()))
  with check ((select private.is_owner()));

create policy deletion_requests_delete_retention on public.deletion_requests
  for delete to authenticated
  using (
    (select private.is_active_staff())
    and status in ('approved', 'rejected')
    and created_at < (now() - interval '3 months')
  );

-- Retention delete policies (3-month Tong Sampah + 1-year expired members + <24h member rollback)
create policy members_delete_expired_retention on public.members
  for delete to authenticated
  using (
    (select private.is_active_staff())
    and end_date < (now() - interval '1 year')
  );

create policy transactions_delete_new_member_or_retention on public.transactions
  for delete to authenticated
  using (
    (
      (select private.is_active_staff())
      and deleted_at is not null
      and deleted_at < (now() - interval '3 months')
    )
    or (
      (select private.has_permission('edit_members'))
      and member_id is not null
      and exists (
        select 1
        from public.members m
        where m.id = transactions.member_id
          and m.created_at > (now() - interval '24 hours')
      )
    )
  );

create policy visits_delete_retention on public.visits
  for delete to authenticated
  using (
    (select private.is_active_staff())
    and deleted_at is not null
    and deleted_at < (now() - interval '3 months')
  );

create policy ledger_delete_retention on public.ledger_entries
  for delete to authenticated
  using (
    (select private.is_active_staff())
    and deleted_at is not null
    and deleted_at < (now() - interval '3 months')
  );

create policy member_visits_delete_retention on public.member_visits
  for delete to authenticated
  using (
    (select private.is_active_staff())
    and deleted_at is not null
    and deleted_at < (now() - interval '3 months')
  );

-- Backfill existing members into membership_periods if any exist without periods
insert into public.membership_periods (
  member_id,
  action_type,
  months,
  start_date,
  end_date,
  total_amount,
  payment_method,
  recorded_by,
  recorded_by_name,
  notes,
  created_at
)
select
  m.id,
  'new',
  1,
  m.start_date,
  m.end_date,
  0,
  'Tunai',
  m.created_by,
  coalesce(nullif(m.created_by_name, ''), 'Staf Costa Gym'),
  'Periode awal',
  m.created_at
from public.members m
where not exists (
  select 1 from public.membership_periods mp where mp.member_id = m.id
);

-- 5. Attribution Helpers & Triggers
create or replace function private.lookup_staff_display_name(p_uid uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select pr.full_name || ' (@' || pr.username || ')'
      from public.profiles pr
      where pr.id = p_uid
      limit 1
    ),
    'Sistem Costa Gym'
  );
$$;

revoke execute on function private.lookup_staff_display_name(uuid) from public, anon;

create or replace function private.populate_member_actor()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := coalesce(new.created_by, (select auth.uid()));
begin
  new.created_by := v_uid;
  if coalesce(btrim(new.created_by_name), '') = '' and v_uid is not null then
    new.created_by_name := private.lookup_staff_display_name(v_uid);
  end if;
  return new;
end;
$$;

create or replace function private.populate_recorder_actor()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := coalesce(new.recorded_by, (select auth.uid()));
begin
  new.recorded_by := v_uid;
  if coalesce(btrim(new.recorded_by_name), '') = '' and v_uid is not null then
    new.recorded_by_name := private.lookup_staff_display_name(v_uid);
  end if;
  return new;
end;
$$;

create or replace function private.populate_deletion_requester()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := coalesce(new.requested_by, (select auth.uid()));
begin
  new.requested_by := v_uid;
  if coalesce(btrim(new.requested_by_name), '') = '' and v_uid is not null then
    new.requested_by_name := private.lookup_staff_display_name(v_uid);
  end if;
  return new;
end;
$$;

revoke execute on function private.populate_member_actor() from public, anon;
revoke execute on function private.populate_recorder_actor() from public, anon;
revoke execute on function private.populate_deletion_requester() from public, anon;

create trigger trg_members_populate_actor
  before insert on public.members
  for each row execute function private.populate_member_actor();

create trigger trg_visits_populate_actor
  before insert on public.visits
  for each row execute function private.populate_recorder_actor();

create trigger trg_transactions_populate_actor
  before insert on public.transactions
  for each row execute function private.populate_recorder_actor();

create trigger trg_ledger_populate_actor
  before insert on public.ledger_entries
  for each row execute function private.populate_recorder_actor();

create trigger trg_membership_periods_populate_actor
  before insert on public.membership_periods
  for each row execute function private.populate_recorder_actor();

create trigger trg_member_visits_populate_actor
  before insert on public.member_visits
  for each row execute function private.populate_recorder_actor();

create trigger trg_deletion_requests_populate_actor
  before insert on public.deletion_requests
  for each row execute function private.populate_deletion_requester();

-- Backfill display names for existing rows that only had UUIDs
update public.members m
set created_by_name = private.lookup_staff_display_name(m.created_by)
where m.created_by is not null and btrim(m.created_by_name) = '';

update public.visits v
set recorded_by_name = private.lookup_staff_display_name(v.recorded_by)
where v.recorded_by is not null and btrim(v.recorded_by_name) = '';

update public.transactions t
set recorded_by_name = private.lookup_staff_display_name(t.recorded_by)
where t.recorded_by is not null and btrim(t.recorded_by_name) = '';

update public.ledger_entries l
set recorded_by_name = private.lookup_staff_display_name(l.recorded_by)
where l.recorded_by is not null and btrim(l.recorded_by_name) = '';

update public.member_visits mv
set recorded_by_name = private.lookup_staff_display_name(mv.recorded_by)
where mv.recorded_by is not null and btrim(mv.recorded_by_name) = '';

-- 6. Guard Functions & Triggers (24h Member Lock, Soft-Delete Guard, Trash 90-day Lock)
create or replace function private.guard_member_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
     and coalesce(current_setting('app.bypass_member_guard', true), '') <> 'on' then
    if (
      new.name is distinct from old.name
      or new.phone is distinct from old.phone
      or new.notes is distinct from old.notes
      or new.member_code is distinct from old.member_code
      or new.card_token is distinct from old.card_token
    ) and not (select private.has_permission('edit_members')) then
      raise exception 'Izin edit_members diperlukan untuk mengubah data profil member.';
    end if;

    if new.end_date < old.end_date
       and old.created_at <= (now() - interval '24 hours') then
      raise exception 'Masa aktif member hanya dapat dikurangi dalam 24 jam pertama setelah pendaftaran. Setelah lewat 1 hari, pengurangan masa aktif terkunci.';
    end if;
  end if;
  return new;
end;
$$;

create or replace function private.guard_transaction_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
     and coalesce(current_setting('app.bypass_tx_guard', true), '') <> 'on' then
    if (
      new.deleted_at is distinct from old.deleted_at
      or new.deleted_by is distinct from old.deleted_by
      or new.deleted_by_name is distinct from old.deleted_by_name
      or new.delete_reason is distinct from old.delete_reason
    ) and not (select private.is_owner()) then
      raise exception 'Hanya Owner yang dapat memindahkan atau memulihkan transaksi dari tong sampah.';
    end if;

    if (
      new.receipt_no is distinct from old.receipt_no
      or new.category is distinct from old.category
      or new.customer_name is distinct from old.customer_name
      or new.member_id is distinct from old.member_id
      or new.shift_id is distinct from old.shift_id
      or new.payment_method is distinct from old.payment_method
      or new.items is distinct from old.items
      or new.total_amount is distinct from old.total_amount
    ) and not (select private.has_permission('edit_transactions')) then
      raise exception 'Izin edit_transactions diperlukan untuk mengubah rincian transaksi.';
    end if;
  end if;
  return new;
end;
$$;

create or replace function private.guard_visit_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
     and coalesce(current_setting('app.bypass_tx_guard', true), '') <> 'on' then
    if (
      new.deleted_at is distinct from old.deleted_at
      or new.deleted_by is distinct from old.deleted_by
      or new.deleted_by_name is distinct from old.deleted_by_name
      or new.delete_reason is distinct from old.delete_reason
    ) and not (select private.is_owner()) then
      raise exception 'Hanya Owner yang dapat memindahkan atau memulihkan riwayat kunjungan dari tong sampah.';
    end if;

    if (
      new.visitor_name is distinct from old.visitor_name
      or new.qty is distinct from old.qty
      or new.unit_price is distinct from old.unit_price
      or new.total_amount is distinct from old.total_amount
      or new.payment_method is distinct from old.payment_method
      or new.shift_id is distinct from old.shift_id
    ) and not (select private.has_permission('edit_transactions')) then
      raise exception 'Izin edit_transactions diperlukan untuk mengubah kunjungan walk-in.';
    end if;
  end if;
  return new;
end;
$$;

create or replace function private.guard_member_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.end_date < (now() - interval '1 year') then
    return old;
  end if;

  if (select auth.uid()) is not null then
    if not (select private.has_permission('edit_members')) then
      raise exception 'Izin edit_members diperlukan untuk menghapus member.';
    end if;

    if old.created_at <= (now() - interval '24 hours') then
      raise exception 'Member yang sudah melewati 1x24 jam sejak pendaftaran terkunci dan tidak dapat dihapus manual (terhapus otomatis bila tidak aktif 1 tahun).';
    end if;
  end if;
  return old;
end;
$$;

create or replace function private.guard_trash_purge()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'transactions' and old.member_id is not null then
    if exists (
      select 1
      from public.members m
      where m.id = old.member_id
        and m.created_at > (now() - interval '24 hours')
    ) then
      return old;
    end if;
  end if;

  if tg_table_name = 'member_visits' and (
    not exists (select 1 from public.members m where m.id = old.member_id)
    or exists (
      select 1
      from public.members m
      where m.id = old.member_id
        and (m.created_at > (now() - interval '24 hours') or m.end_date < (now() - interval '1 year'))
    )
  ) then
    return old;
  end if;

  if old.deleted_at is not null and old.deleted_at < (now() - interval '3 months') then
    return old;
  end if;

  raise exception 'Data tidak dapat dihapus permanen secara manual. Pindahkan ke Tong Sampah (otomatis bersih setelah 3 bulan).';
end;
$$;

revoke execute on function private.guard_member_delete() from public, anon;
revoke execute on function private.guard_trash_purge() from public, anon;

create trigger trg_members_guard_delete
  before delete on public.members
  for each row execute function private.guard_member_delete();

create trigger trg_transactions_guard_trash_purge
  before delete on public.transactions
  for each row execute function private.guard_trash_purge();

create trigger trg_visits_guard_trash_purge
  before delete on public.visits
  for each row execute function private.guard_trash_purge();

create trigger trg_ledger_guard_trash_purge
  before delete on public.ledger_entries
  for each row execute function private.guard_trash_purge();

create trigger trg_member_visits_guard_trash_purge
  before delete on public.member_visits
  for each row execute function private.guard_trash_purge();
