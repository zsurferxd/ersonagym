-- Costa Gym Production Initial Schema, Indexes, RLS, and RPCs
-- Follows Supabase & PostgreSQL best practices

create extension if not exists pgcrypto with schema extensions;

-- 1. Private helper schema (not exposed to PostgREST Data API)
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- 2. Tables in public schema
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null,
  full_name text not null,
  role text not null default 'kasir' check (role in ('owner', 'kasir')),
  permissions jsonb not null default '{"dashboard":false,"view_shift_history":false,"edit_members":false,"edit_transactions":false,"manage_pricing":false}'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.settings (
  id integer primary key default 1 check (id = 1),
  business_name text not null default 'Costa Gym',
  walkin_price integer not null default 30000 check (walkin_price >= 0),
  member_monthly_price integer not null default 175000 check (member_monthly_price >= 0),
  updated_at timestamptz not null default now()
);

insert into public.settings (id, business_name, walkin_price, member_monthly_price)
values (1, 'Costa Gym', 30000, 175000)
on conflict (id) do nothing;

create sequence if not exists public.member_code_seq start 1;

create table if not exists public.members (
  id uuid primary key default gen_random_uuid(),
  member_code text unique not null,
  card_token text unique not null check (char_length(card_token) between 22 and 24),
  name text not null,
  phone text not null,
  notes text not null default '',
  photo_url text,
  start_date timestamptz not null,
  end_date timestamptz not null,
  membership_history jsonb not null default '[]'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_members_end_date on public.members (end_date);
create index if not exists idx_members_created_by on public.members (created_by);

create table if not exists public.member_visits (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  visited_at timestamptz not null default now(),
  method text not null default 'qr' check (method in ('qr', 'manual')),
  recorded_by uuid references auth.users(id) on delete set null
);

create index if not exists idx_member_visits_member_visited on public.member_visits (member_id, visited_at desc);
create index if not exists idx_member_visits_visited_at on public.member_visits (visited_at desc);
create index if not exists idx_member_visits_recorded_by on public.member_visits (recorded_by);

create table if not exists public.shifts (
  id uuid primary key default gen_random_uuid(),
  cashier_user_id uuid references auth.users(id) on delete set null,
  cashier_name text not null,
  shift_label text not null default 'Shift Manual',
  time_range text not null default '08:00 - 17:00',
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  opening_cash integer not null check (opening_cash >= 0),
  cash_total integer not null default 0 check (cash_total >= 0),
  qris_total integer not null default 0 check (qris_total >= 0),
  transfer_total integer not null default 0 check (transfer_total >= 0),
  expected_cash integer not null default 0,
  actual_cash integer,
  variance integer,
  notes text not null default '',
  status text not null default 'open' check (status in ('open', 'closed'))
);

create index if not exists idx_shifts_status_opened_at on public.shifts (status, opened_at desc);
create index if not exists idx_shifts_cashier_user_id on public.shifts (cashier_user_id);
create unique index if not exists uniq_shifts_single_open on public.shifts (status) where (status = 'open');

create table if not exists public.visits (
  id uuid primary key default gen_random_uuid(),
  visitor_name text not null default 'Pengunjung Harian',
  qty integer not null default 1 check (qty > 0),
  unit_price integer not null default 30000 check (unit_price >= 0),
  total_amount integer not null check (total_amount >= 0),
  payment_method text not null check (payment_method in ('Tunai', 'QRIS', 'Transfer')),
  qris_proof_url text,
  visited_at timestamptz not null default now(),
  shift_id uuid references public.shifts(id) on delete set null,
  recorded_by uuid references auth.users(id) on delete set null
);

create index if not exists idx_visits_visited_at on public.visits (visited_at desc);
create index if not exists idx_visits_shift_id on public.visits (shift_id);
create index if not exists idx_visits_recorded_by on public.visits (recorded_by);

create table if not exists public.pos_items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null default 'Minuman',
  price integer not null check (price >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  receipt_no text unique not null,
  category text not null check (category in ('Tiket Harian', 'Membership', 'Belanja')),
  customer_name text not null,
  member_id uuid references public.members(id) on delete set null,
  shift_id uuid references public.shifts(id) on delete set null,
  payment_method text not null check (payment_method in ('Tunai', 'QRIS', 'Transfer')),
  qris_proof_url text,
  items jsonb not null,
  total_amount integer not null check (total_amount >= 0),
  recorded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_transactions_created_at on public.transactions (created_at desc);
create index if not exists idx_transactions_shift_id on public.transactions (shift_id);
create index if not exists idx_transactions_member_id on public.transactions (member_id);
create index if not exists idx_transactions_recorded_by on public.transactions (recorded_by);

create table if not exists public.ledger_entries (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('income', 'expense')),
  title text not null,
  category text not null default 'Operasional',
  amount integer not null check (amount >= 0),
  payment_method text not null default 'Tunai' check (payment_method in ('Tunai', 'QRIS', 'Transfer')),
  notes text not null default '',
  recorded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_ledger_entries_created_at on public.ledger_entries (created_at desc);
create index if not exists idx_ledger_entries_recorded_by on public.ledger_entries (recorded_by);

-- 3. Private Security & Token Helpers
create or replace function private.is_active_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and is_active = true
  );
$$;

create or replace function private.is_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role = 'owner'
      and is_active = true
  );
$$;

create or replace function private.has_permission(p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and is_active = true
      and (
        role = 'owner'
        or coalesce((permissions ->> p_key)::boolean, false) = true
      )
  );
$$;

create or replace function private.generate_card_token()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  raw_bytes bytea := extensions.gen_random_bytes(24);
  result text := '';
  i integer;
begin
  for i in 0..23 loop
    result := result || substr(alphabet, (get_byte(raw_bytes, i) % length(alphabet)) + 1, 1);
  end loop;
  return result;
end;
$$;

create or replace function private.assign_member_defaults()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  seq_val bigint;
begin
  if new.member_code is null or btrim(new.member_code) = '' then
    seq_val := nextval('public.member_code_seq');
    new.member_code := 'CST-' || lpad(seq_val::text, 3, '0');
  end if;
  if new.card_token is null or char_length(btrim(new.card_token)) < 22 then
    new.card_token := private.generate_card_token();
  end if;
  if new.created_by is null then
    new.created_by := (select auth.uid());
  end if;
  return new;
end;
$$;

create or replace function private.guard_member_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Bypass guard for postgres/service_role direct operations (auth.uid() is null)
  if (select auth.uid()) is not null then
    if (
      new.name is distinct from old.name
      or new.phone is distinct from old.phone
      or new.notes is distinct from old.notes
      or new.member_code is distinct from old.member_code
      or new.card_token is distinct from old.card_token
    ) and not (select private.has_permission('edit_members')) then
      raise exception 'Izin edit_members diperlukan untuk mengubah data profil member.';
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
  if (select auth.uid()) is not null then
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
  if (select auth.uid()) is not null then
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

create or replace function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke execute on function private.is_active_staff() from public, anon;
revoke execute on function private.is_owner() from public, anon;
revoke execute on function private.has_permission(text) from public, anon;
revoke execute on function private.generate_card_token() from public, anon, authenticated;
revoke execute on function private.assign_member_defaults() from public, anon, authenticated;
revoke execute on function private.guard_member_update() from public, anon, authenticated;
revoke execute on function private.guard_transaction_update() from public, anon, authenticated;
revoke execute on function private.guard_visit_update() from public, anon, authenticated;
revoke execute on function private.touch_updated_at() from public, anon, authenticated;

grant execute on function private.is_active_staff() to authenticated;
grant execute on function private.is_owner() to authenticated;
grant execute on function private.has_permission(text) to authenticated;

drop trigger if exists trg_members_defaults on public.members;
create trigger trg_members_defaults
  before insert on public.members
  for each row execute function private.assign_member_defaults();

drop trigger if exists trg_members_guard_update on public.members;
create trigger trg_members_guard_update
  before update on public.members
  for each row execute function private.guard_member_update();

drop trigger if exists trg_transactions_guard_update on public.transactions;
create trigger trg_transactions_guard_update
  before update on public.transactions
  for each row execute function private.guard_transaction_update();

drop trigger if exists trg_visits_guard_update on public.visits;
create trigger trg_visits_guard_update
  before update on public.visits
  for each row execute function private.guard_visit_update();

drop trigger if exists trg_members_updated_at on public.members;
create trigger trg_members_updated_at
  before update on public.members
  for each row execute function private.touch_updated_at();

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function private.touch_updated_at();

drop trigger if exists trg_settings_updated_at on public.settings;
create trigger trg_settings_updated_at
  before update on public.settings
  for each row execute function private.touch_updated_at();

-- 4. Explicit Grants & Row Level Security
revoke all on all tables in schema public from public, anon;
revoke all on all sequences in schema public from public, anon;

grant select, update on public.profiles to authenticated;
grant select, update on public.settings to authenticated;
grant select, insert, update, delete on public.members to authenticated;
grant select, insert, delete on public.member_visits to authenticated;
grant select, insert, update on public.shifts to authenticated;
grant select, insert, update, delete on public.visits to authenticated;
grant select, insert, update, delete on public.pos_items to authenticated;
grant select, insert, update, delete on public.transactions to authenticated;
grant select, insert, update, delete on public.ledger_entries to authenticated;
grant usage, select on sequence public.member_code_seq to authenticated;

alter table public.profiles enable row level security;
alter table public.settings enable row level security;
alter table public.members enable row level security;
alter table public.member_visits enable row level security;
alter table public.shifts enable row level security;
alter table public.visits enable row level security;
alter table public.pos_items enable row level security;
alter table public.transactions enable row level security;
alter table public.ledger_entries enable row level security;

-- profiles RLS
create policy profiles_select_self_or_owner on public.profiles
  for select to authenticated
  using ((select auth.uid()) = id or (select private.is_owner()));

create policy profiles_update_owner on public.profiles
  for update to authenticated
  using ((select private.is_owner()))
  with check ((select private.is_owner()));

-- settings RLS
create policy settings_select_staff on public.settings
  for select to authenticated
  using ((select private.is_active_staff()));

create policy settings_update_pricing on public.settings
  for update to authenticated
  using ((select private.has_permission('manage_pricing')))
  with check ((select private.has_permission('manage_pricing')));

-- members RLS
create policy members_select_staff on public.members
  for select to authenticated
  using ((select private.is_active_staff()));

create policy members_insert_staff on public.members
  for insert to authenticated
  with check ((select private.is_active_staff()));

create policy members_update_staff on public.members
  for update to authenticated
  using ((select private.is_active_staff()))
  with check ((select private.is_active_staff()));

create policy members_delete_permitted on public.members
  for delete to authenticated
  using ((select private.has_permission('edit_members')));

-- member_visits RLS
create policy member_visits_select_staff on public.member_visits
  for select to authenticated
  using ((select private.is_active_staff()));

create policy member_visits_insert_staff on public.member_visits
  for insert to authenticated
  with check ((select private.is_active_staff()));

create policy member_visits_delete_permitted on public.member_visits
  for delete to authenticated
  using ((select private.has_permission('edit_members')));

-- shifts RLS
create policy shifts_select_open_or_history on public.shifts
  for select to authenticated
  using (
    (select private.is_active_staff())
    and (status = 'open' or (select private.has_permission('view_shift_history')))
  );

create policy shifts_insert_staff on public.shifts
  for insert to authenticated
  with check ((select private.is_active_staff()));

create policy shifts_update_open_or_owner on public.shifts
  for update to authenticated
  using ((select private.is_active_staff()) and (status = 'open' or (select private.is_owner())))
  with check ((select private.is_active_staff()));

-- visits RLS
create policy visits_select_staff on public.visits
  for select to authenticated
  using ((select private.is_active_staff()));

create policy visits_insert_staff on public.visits
  for insert to authenticated
  with check ((select private.is_active_staff()));

create policy visits_update_staff on public.visits
  for update to authenticated
  using ((select private.is_active_staff()))
  with check ((select private.is_active_staff()));

create policy visits_delete_permitted on public.visits
  for delete to authenticated
  using ((select private.has_permission('edit_transactions')));

-- pos_items RLS
create policy pos_items_select_staff on public.pos_items
  for select to authenticated
  using ((select private.is_active_staff()));

create policy pos_items_insert_staff on public.pos_items
  for insert to authenticated
  with check ((select private.is_active_staff()));

create policy pos_items_update_staff on public.pos_items
  for update to authenticated
  using ((select private.is_active_staff()))
  with check ((select private.is_active_staff()));

create policy pos_items_delete_owner on public.pos_items
  for delete to authenticated
  using ((select private.is_owner()));

-- transactions RLS
create policy transactions_select_staff on public.transactions
  for select to authenticated
  using ((select private.is_active_staff()));

create policy transactions_insert_staff on public.transactions
  for insert to authenticated
  with check ((select private.is_active_staff()));

create policy transactions_update_staff on public.transactions
  for update to authenticated
  using ((select private.is_active_staff()))
  with check ((select private.is_active_staff()));

create policy transactions_delete_permitted on public.transactions
  for delete to authenticated
  using ((select private.has_permission('edit_transactions')));

-- ledger_entries RLS
create policy ledger_select_dashboard on public.ledger_entries
  for select to authenticated
  using ((select private.has_permission('dashboard')));

create policy ledger_insert_dashboard on public.ledger_entries
  for insert to authenticated
  with check ((select private.has_permission('dashboard')));

create policy ledger_update_permitted on public.ledger_entries
  for update to authenticated
  using ((select private.has_permission('edit_transactions')))
  with check ((select private.has_permission('edit_transactions')));

create policy ledger_delete_permitted on public.ledger_entries
  for delete to authenticated
  using ((select private.has_permission('edit_transactions')));

-- 5. RPC Functions (Public Card + Reception QR Check-in + Server Shift Close)

-- Public Member Card RPC: returns ONLY non-sensitive public fields (hides phone & notes)
create or replace function public.get_public_member_card(p_card_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_token text := btrim(coalesce(p_card_token, ''));
  v_row record;
begin
  if char_length(v_token) < 16 then
    return null;
  end if;

  select
    m.member_code,
    m.card_token,
    m.name,
    m.photo_url,
    m.start_date,
    m.end_date
  into v_row
  from public.members m
  where m.card_token = v_token
  limit 1;

  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'member_code', v_row.member_code,
    'card_token', v_row.card_token,
    'name', v_row.name,
    'photo_url', v_row.photo_url,
    'start_date', v_row.start_date,
    'end_date', v_row.end_date
  );
end;
$$;

revoke execute on function public.get_public_member_card(text) from public;
grant execute on function public.get_public_member_card(text) to anon, authenticated;

-- Reception QR / Manual Check-in RPC
create or replace function public.record_member_visit_by_token(
  p_token_or_code text,
  p_method text default 'qr',
  p_force boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_raw text := btrim(coalesce(p_token_or_code, ''));
  v_clean text := v_raw;
  v_member public.members%rowtype;
  v_latest public.member_visits%rowtype;
  v_inserted public.member_visits%rowtype;
  v_total_visits integer := 0;
  v_days_left integer;
  v_status_label text;
  v_method text := case when p_method = 'manual' then 'manual' else 'qr' end;
begin
  if not (select private.is_active_staff()) then
    raise exception 'Akses ditolak: akun staf tidak aktif atau belum login.';
  end if;

  if v_raw = '' then
    return jsonb_build_object('status', 'not_found', 'member', null, 'visit', null, 'total_visits', 0);
  end if;

  -- Extract token from URLs like https://costagym.ersona.site/member/<token> or ?checkin=<token>
  if v_clean ~* '/member/' then
    v_clean := regexp_replace(v_clean, '^.*/member/([^/?#]+).*$', '\1');
  elsif v_clean ~* '[?&](checkin|card|token)=' then
    v_clean := regexp_replace(v_clean, '^.*[?&](checkin|card|token)=([^&#]+).*$', '\2');
  end if;
  v_clean := btrim(v_clean);

  select *
  into v_member
  from public.members m
  where m.card_token = v_clean
     or lower(m.member_code) = lower(v_clean)
     or m.id::text = v_clean
  limit 1;

  if not found then
    return jsonb_build_object('status', 'not_found', 'member', null, 'visit', null, 'total_visits', 0);
  end if;

  v_days_left := ((v_member.end_date at time zone 'Asia/Jakarta')::date - (now() at time zone 'Asia/Jakarta')::date);
  v_status_label := case
    when v_days_left < 0 then 'expired'
    when v_days_left <= 7 then 'hampir_habis'
    else 'aktif'
  end;

  select count(*)::integer
  into v_total_visits
  from public.member_visits mv
  where mv.member_id = v_member.id;

  if v_status_label = 'expired' and not coalesce(p_force, false) then
    return jsonb_build_object(
      'status', 'expired',
      'member_status', v_status_label,
      'total_visits', v_total_visits,
      'member', jsonb_build_object(
        'id', v_member.id,
        'member_code', v_member.member_code,
        'card_token', v_member.card_token,
        'name', v_member.name,
        'phone', v_member.phone,
        'photo_url', v_member.photo_url,
        'start_date', v_member.start_date,
        'end_date', v_member.end_date,
        'status', v_status_label
      ),
      'visit', null
    );
  end if;

  select *
  into v_latest
  from public.member_visits mv
  where mv.member_id = v_member.id
  order by mv.visited_at desc
  limit 1;

  if found and v_latest.visited_at > (now() - interval '60 seconds') then
    return jsonb_build_object(
      'status', 'already_checked_in',
      'member_status', v_status_label,
      'total_visits', v_total_visits,
      'member', jsonb_build_object(
        'id', v_member.id,
        'member_code', v_member.member_code,
        'card_token', v_member.card_token,
        'name', v_member.name,
        'phone', v_member.phone,
        'photo_url', v_member.photo_url,
        'start_date', v_member.start_date,
        'end_date', v_member.end_date,
        'status', v_status_label
      ),
      'visit', jsonb_build_object(
        'id', v_latest.id,
        'visited_at', v_latest.visited_at,
        'method', v_latest.method
      )
    );
  end if;

  insert into public.member_visits (member_id, method, recorded_by)
  values (v_member.id, v_method, (select auth.uid()))
  returning * into v_inserted;

  v_total_visits := v_total_visits + 1;

  return jsonb_build_object(
    'status', 'checked_in',
    'member_status', v_status_label,
    'total_visits', v_total_visits,
    'member', jsonb_build_object(
      'id', v_member.id,
      'member_code', v_member.member_code,
      'card_token', v_member.card_token,
      'name', v_member.name,
      'phone', v_member.phone,
      'photo_url', v_member.photo_url,
      'start_date', v_member.start_date,
      'end_date', v_member.end_date,
      'status', v_status_label
    ),
    'visit', jsonb_build_object(
      'id', v_inserted.id,
      'visited_at', v_inserted.visited_at,
      'method', v_inserted.method
    )
  );
end;
$$;

revoke execute on function public.record_member_visit_by_token(text, text, boolean) from public, anon;
grant execute on function public.record_member_visit_by_token(text, text, boolean) to authenticated;

-- Server-authoritative Shift Close RPC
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
    closed_at = now(),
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

  return v_shift;
end;
$$;

revoke execute on function public.close_active_shift(uuid, integer, text) from public, anon;
grant execute on function public.close_active_shift(uuid, integer, text) to authenticated;
