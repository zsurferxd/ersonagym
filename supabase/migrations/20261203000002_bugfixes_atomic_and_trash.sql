-- Costa Gym Bugfix Migration:
-- 1. Fix ensure_active_shift tx guard bypass & exclude soft-deleted rows
-- 2. Add 'ledger_entry' support to soft-delete, restore, and deletion_requests
-- 3. Add atomic transaction RPCs for walk-in visits, new member registration, and member renewal

create or replace function private.generate_receipt_no()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_date text := to_char(now() at time zone 'Asia/Jakarta', 'YYYYMMDD');
  v_hex text := upper(encode(extensions.gen_random_bytes(3), 'hex'));
begin
  return 'INV-' || v_date || '-' || v_hex;
end;
$$;

revoke execute on function private.generate_receipt_no() from public, anon, authenticated;

-- 1. Fix ensure_active_shift so regular kasir without edit_transactions can attach unassigned active transactions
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

  perform set_config('app.bypass_tx_guard', 'on', true);

  update public.transactions
  set shift_id = v_shift.id
  where shift_id is null
    and deleted_at is null
    and created_at >= v_since;

  update public.visits
  set shift_id = v_shift.id
  where shift_id is null
    and deleted_at is null
    and visited_at >= v_since;

  perform set_config('app.bypass_tx_guard', 'off', true);

  return v_shift;
end;
$$;

revoke execute on function public.ensure_active_shift(text) from public, anon;
grant execute on function public.ensure_active_shift(text) to authenticated;

-- 2. Extend soft-delete, restore, and deletion_requests to support 'ledger_entry'
alter table public.deletion_requests
  drop constraint if exists deletion_requests_target_type_check;

alter table public.deletion_requests
  add constraint deletion_requests_target_type_check
  check (target_type in ('visit', 'transaction', 'member_visit', 'ledger_entry'));

create or replace function public.owner_soft_delete_item(
  p_target_type text,
  p_target_id uuid,
  p_reason text default ''
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_actor text;
  v_clean_reason text := btrim(coalesce(p_reason, ''));
  v_now timestamptz := now();
  v_visit public.visits%rowtype;
  v_linked_visit_id uuid;
  v_linked_tx_updated boolean := false;
begin
  if not (select private.is_owner()) then
    raise exception 'Akses ditolak: hanya Owner yang dapat memindahkan riwayat ke tong sampah.';
  end if;

  v_actor := private.lookup_staff_display_name(v_uid);
  perform set_config('app.bypass_tx_guard', 'on', true);

  if p_target_type = 'visit' then
    select * into v_visit
    from public.visits v
    where v.id = p_target_id
      and v.deleted_at is null
    for update;

    if not found then
      raise exception 'Riwayat kunjungan tidak ditemukan atau sudah di tong sampah.';
    end if;

    update public.visits
    set
      deleted_at = v_now,
      deleted_by = v_uid,
      deleted_by_name = v_actor,
      delete_reason = coalesce(nullif(v_clean_reason, ''), nullif(delete_reason, ''), 'Dihapus Owner')
    where id = p_target_id;

    update public.transactions
    set
      deleted_at = v_now,
      deleted_by = v_uid,
      deleted_by_name = v_actor,
      delete_reason = coalesce(nullif(v_clean_reason, ''), 'Terkait penghapusan kunjungan')
    where visit_id = p_target_id
      and deleted_at is null;

    v_linked_tx_updated := found;

    if not v_linked_tx_updated then
      update public.transactions
      set
        visit_id = p_target_id,
        deleted_at = v_now,
        deleted_by = v_uid,
        deleted_by_name = v_actor,
        delete_reason = coalesce(nullif(v_clean_reason, ''), 'Terkait penghapusan kunjungan')
      where id = (
        select t.id
        from public.transactions t
        where t.visit_id is null
          and t.deleted_at is null
          and t.category = 'Tiket Harian'
          and t.total_amount = v_visit.total_amount
          and abs(extract(epoch from (t.created_at - v_visit.visited_at))) <= 10
        order by abs(extract(epoch from (t.created_at - v_visit.visited_at))) asc
        limit 1
      );
    end if;

  elsif p_target_type = 'transaction' then
    select t.visit_id
    into v_linked_visit_id
    from public.transactions t
    where t.id = p_target_id;

    update public.transactions
    set
      deleted_at = v_now,
      deleted_by = v_uid,
      deleted_by_name = v_actor,
      delete_reason = coalesce(nullif(v_clean_reason, ''), nullif(delete_reason, ''), 'Dihapus Owner')
    where id = p_target_id
      and deleted_at is null;

    if not found then
      raise exception 'Transaksi tidak ditemukan atau sudah di tong sampah.';
    end if;

    if v_linked_visit_id is not null then
      update public.visits
      set
        deleted_at = v_now,
        deleted_by = v_uid,
        deleted_by_name = v_actor,
        delete_reason = coalesce(nullif(v_clean_reason, ''), 'Terkait penghapusan transaksi')
      where id = v_linked_visit_id
        and deleted_at is null;
    end if;

  elsif p_target_type = 'member_visit' then
    update public.member_visits
    set
      deleted_at = v_now,
      deleted_by = v_uid,
      deleted_by_name = v_actor,
      delete_reason = coalesce(nullif(v_clean_reason, ''), nullif(delete_reason, ''), 'Dihapus Owner')
    where id = p_target_id
      and deleted_at is null;

    if not found then
      raise exception 'Kunjungan member tidak ditemukan atau sudah di tong sampah.';
    end if;

  elsif p_target_type = 'ledger_entry' then
    update public.ledger_entries
    set
      deleted_at = v_now,
      deleted_by = v_uid,
      deleted_by_name = v_actor,
      delete_reason = coalesce(nullif(v_clean_reason, ''), nullif(delete_reason, ''), 'Dihapus Owner dari Buku Kas')
    where id = p_target_id
      and deleted_at is null;

    if not found then
      raise exception 'Catatan kas tidak ditemukan atau sudah di tong sampah.';
    end if;
  else
    raise exception 'Tipe data target tidak valid.';
  end if;

  update public.deletion_requests
  set
    status = 'approved',
    reviewed_by = v_uid,
    reviewed_by_name = v_actor,
    review_notes = coalesce(nullif(v_clean_reason, ''), 'Disetujui / dihapus langsung oleh Owner'),
    reviewed_at = v_now
  where target_type = p_target_type
    and target_id = p_target_id
    and status = 'pending';

  perform set_config('app.bypass_tx_guard', 'off', true);

  return true;
end;
$$;

create or replace function public.owner_restore_deleted_item(
  p_target_type text,
  p_target_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_linked_visit_id uuid;
begin
  if not (select private.is_owner()) then
    raise exception 'Akses ditolak: hanya Owner yang dapat memulihkan data dari tong sampah.';
  end if;

  perform set_config('app.bypass_tx_guard', 'on', true);

  if p_target_type = 'visit' then
    update public.visits
    set
      deleted_at = null,
      deleted_by = null,
      deleted_by_name = '',
      delete_reason = ''
    where id = p_target_id
      and deleted_at is not null;

    if not found then
      raise exception 'Item kunjungan di tong sampah tidak ditemukan.';
    end if;

    update public.transactions
    set
      deleted_at = null,
      deleted_by = null,
      deleted_by_name = '',
      delete_reason = ''
    where visit_id = p_target_id
      and deleted_at is not null;

  elsif p_target_type = 'transaction' then
    select t.visit_id
    into v_linked_visit_id
    from public.transactions t
    where t.id = p_target_id;

    update public.transactions
    set
      deleted_at = null,
      deleted_by = null,
      deleted_by_name = '',
      delete_reason = ''
    where id = p_target_id
      and deleted_at is not null;

    if not found then
      raise exception 'Item transaksi di tong sampah tidak ditemukan.';
    end if;

    if v_linked_visit_id is not null then
      update public.visits
      set
        deleted_at = null,
        deleted_by = null,
        deleted_by_name = '',
        delete_reason = ''
      where id = v_linked_visit_id
        and deleted_at is not null;
    end if;

  elsif p_target_type = 'member_visit' then
    update public.member_visits
    set
      deleted_at = null,
      deleted_by = null,
      deleted_by_name = '',
      delete_reason = ''
    where id = p_target_id
      and deleted_at is not null;

    if not found then
      raise exception 'Kunjungan member di tong sampah tidak ditemukan.';
    end if;

  elsif p_target_type = 'ledger_entry' then
    update public.ledger_entries
    set
      deleted_at = null,
      deleted_by = null,
      deleted_by_name = '',
      delete_reason = ''
    where id = p_target_id
      and deleted_at is not null;

    if not found then
      raise exception 'Catatan kas di tong sampah tidak ditemukan.';
    end if;
  else
    raise exception 'Tipe item tidak valid.';
  end if;

  perform set_config('app.bypass_tx_guard', 'off', true);

  return true;
end;
$$;

revoke execute on function public.owner_soft_delete_item(text, uuid, text) from public, anon;
grant execute on function public.owner_soft_delete_item(text, uuid, text) to authenticated;

revoke execute on function public.owner_restore_deleted_item(text, uuid) from public, anon;
grant execute on function public.owner_restore_deleted_item(text, uuid) to authenticated;

-- 3. Atomic RPCs (visits + transactions, members + transactions + membership_periods)
create or replace function public.create_walkin_atomic(
  p_visitor_name text,
  p_qty integer default 1,
  p_payment_method text default 'Tunai',
  p_qris_proof_url text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_actor text;
  v_qty integer := greatest(1, coalesce(p_qty, 1));
  v_name text := coalesce(nullif(btrim(p_visitor_name), ''), 'Pengunjung Harian');
  v_unit_price integer := 30000;
  v_total integer := 0;
  v_qris_url text;
  v_shift public.shifts%rowtype;
  v_visit public.visits%rowtype;
  v_tx public.transactions%rowtype;
  v_items jsonb;
begin
  if not (select private.is_active_staff()) then
    raise exception 'Akses ditolak: akun staf tidak aktif atau belum login.';
  end if;

  if p_payment_method not in ('Tunai', 'QRIS', 'Transfer') then
    raise exception 'Metode pembayaran tidak valid.';
  end if;

  v_actor := private.lookup_staff_display_name(v_uid);
  v_shift := public.ensure_active_shift(coalesce(nullif(v_actor, ''), 'Staff Costa Gym'));

  select coalesce(s.walkin_price, 30000)
  into v_unit_price
  from public.settings s
  where s.id = 1;

  v_unit_price := greatest(0, coalesce(v_unit_price, 30000));
  v_total := greatest(0, v_qty * v_unit_price);
  v_qris_url := case
    when p_payment_method = 'QRIS' then nullif(btrim(coalesce(p_qris_proof_url, '')), '')
    else null
  end;

  insert into public.visits (
    visitor_name,
    qty,
    unit_price,
    total_amount,
    payment_method,
    qris_proof_url,
    shift_id,
    recorded_by,
    recorded_by_name
  )
  values (
    v_name,
    v_qty,
    v_unit_price,
    v_total,
    p_payment_method,
    v_qris_url,
    v_shift.id,
    v_uid,
    v_actor
  )
  returning * into v_visit;

  v_items := jsonb_build_array(
    jsonb_build_object(
      'name', 'Tiket Harian Gym',
      'qty', v_qty,
      'price', v_unit_price
    )
  );

  insert into public.transactions (
    receipt_no,
    category,
    customer_name,
    member_id,
    visit_id,
    shift_id,
    payment_method,
    qris_proof_url,
    items,
    total_amount,
    recorded_by,
    recorded_by_name
  )
  values (
    private.generate_receipt_no(),
    'Tiket Harian',
    v_name,
    null,
    v_visit.id,
    v_shift.id,
    p_payment_method,
    v_qris_url,
    v_items,
    v_total,
    v_uid,
    v_actor
  )
  returning * into v_tx;

  return jsonb_build_object(
    'visit', to_jsonb(v_visit),
    'transaction', to_jsonb(v_tx)
  );
end;
$$;

create or replace function public.create_member_atomic(
  p_name text,
  p_phone text,
  p_notes text default '',
  p_photo_url text default null,
  p_start_date timestamptz default now(),
  p_end_date timestamptz default null,
  p_months integer default 1,
  p_payment_method text default 'Tunai',
  p_qris_proof_url text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_actor text;
  v_clean_name text := btrim(coalesce(p_name, ''));
  v_clean_phone text := btrim(coalesce(p_phone, ''));
  v_clean_notes text := btrim(coalesce(p_notes, ''));
  v_months integer := greatest(1, coalesce(p_months, 1));
  v_start timestamptz := coalesce(p_start_date, now());
  v_end timestamptz;
  v_price integer := 175000;
  v_total integer := 0;
  v_qris_url text;
  v_photo_url text := nullif(btrim(coalesce(p_photo_url, '')), '');
  v_shift public.shifts%rowtype;
  v_member public.members%rowtype;
  v_tx public.transactions%rowtype;
  v_period public.membership_periods%rowtype;
  v_items jsonb;
begin
  if not (select private.is_active_staff()) then
    raise exception 'Akses ditolak: akun staf tidak aktif atau belum login.';
  end if;

  if v_clean_name = '' or v_clean_phone = '' then
    raise exception 'Nama lengkap dan nomor HP member wajib diisi.';
  end if;

  if p_payment_method not in ('Tunai', 'QRIS', 'Transfer') then
    raise exception 'Metode pembayaran tidak valid.';
  end if;

  v_end := coalesce(p_end_date, v_start + make_interval(months => v_months));
  if v_end < v_start then
    raise exception 'Tanggal berakhir tidak boleh lebih awal dari tanggal mulai.';
  end if;

  v_actor := private.lookup_staff_display_name(v_uid);
  v_shift := public.ensure_active_shift(coalesce(nullif(v_actor, ''), 'Staff Costa Gym'));

  select coalesce(s.member_monthly_price, 175000)
  into v_price
  from public.settings s
  where s.id = 1;

  v_price := greatest(0, coalesce(v_price, 175000));
  v_total := greatest(0, v_months * v_price);
  v_qris_url := case
    when p_payment_method = 'QRIS' then nullif(btrim(coalesce(p_qris_proof_url, '')), '')
    else null
  end;

  insert into public.members (
    member_code,
    card_token,
    name,
    phone,
    notes,
    photo_url,
    start_date,
    end_date,
    membership_history,
    created_by,
    created_by_name
  )
  values (
    '',
    '',
    v_clean_name,
    v_clean_phone,
    v_clean_notes,
    v_photo_url,
    v_start,
    v_end,
    jsonb_build_array(
      jsonb_build_object(
        'startDate', v_start,
        'endDate', v_end,
        'months', v_months,
        'note', 'Member baru'
      )
    ),
    v_uid,
    v_actor
  )
  returning * into v_member;

  v_items := jsonb_build_array(
    jsonb_build_object(
      'name', 'Membership Baru (' || v_months || ' Bulan)',
      'qty', v_months,
      'price', v_price
    )
  );

  insert into public.transactions (
    receipt_no,
    category,
    customer_name,
    member_id,
    visit_id,
    shift_id,
    payment_method,
    qris_proof_url,
    items,
    total_amount,
    recorded_by,
    recorded_by_name
  )
  values (
    private.generate_receipt_no(),
    'Membership',
    v_member.name,
    v_member.id,
    null,
    v_shift.id,
    p_payment_method,
    v_qris_url,
    v_items,
    v_total,
    v_uid,
    v_actor
  )
  returning * into v_tx;

  insert into public.membership_periods (
    member_id,
    action_type,
    months,
    start_date,
    end_date,
    price_per_month,
    total_amount,
    payment_method,
    transaction_id,
    recorded_by,
    recorded_by_name,
    notes
  )
  values (
    v_member.id,
    'new',
    v_months,
    v_start,
    v_end,
    v_price,
    v_total,
    p_payment_method,
    v_tx.id,
    v_uid,
    v_actor,
    'Pendaftaran member baru'
  )
  returning * into v_period;

  return jsonb_build_object(
    'member', to_jsonb(v_member),
    'transaction', to_jsonb(v_tx),
    'period', to_jsonb(v_period)
  );
end;
$$;

create or replace function public.renew_member_atomic(
  p_member_id uuid,
  p_start_date timestamptz default now(),
  p_end_date timestamptz default null,
  p_months integer default 1,
  p_payment_method text default 'Tunai',
  p_qris_proof_url text default null,
  p_notes text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_actor text;
  v_existing public.members%rowtype;
  v_months integer := greatest(1, coalesce(p_months, 1));
  v_start timestamptz := coalesce(p_start_date, now());
  v_end timestamptz;
  v_price integer := 175000;
  v_total integer := 0;
  v_qris_url text;
  v_clean_notes text := coalesce(nullif(btrim(p_notes), ''), 'Perpanjang membership');
  v_shift public.shifts%rowtype;
  v_tx public.transactions%rowtype;
  v_period public.membership_periods%rowtype;
  v_items jsonb;
begin
  if not (select private.is_active_staff()) then
    raise exception 'Akses ditolak: akun staf tidak aktif atau belum login.';
  end if;

  if p_payment_method not in ('Tunai', 'QRIS', 'Transfer') then
    raise exception 'Metode pembayaran tidak valid.';
  end if;

  select *
  into v_existing
  from public.members m
  where m.id = p_member_id
  for update;

  if not found then
    raise exception 'Data member tidak ditemukan.';
  end if;

  v_end := coalesce(p_end_date, v_start + make_interval(months => v_months));
  if v_end < v_start then
    raise exception 'Tanggal berakhir tidak boleh lebih awal dari tanggal mulai.';
  end if;

  v_actor := private.lookup_staff_display_name(v_uid);
  v_shift := public.ensure_active_shift(coalesce(nullif(v_actor, ''), 'Staff Costa Gym'));

  select coalesce(s.member_monthly_price, 175000)
  into v_price
  from public.settings s
  where s.id = 1;

  v_price := greatest(0, coalesce(v_price, 175000));
  v_total := greatest(0, v_months * v_price);
  v_qris_url := case
    when p_payment_method = 'QRIS' then nullif(btrim(coalesce(p_qris_proof_url, '')), '')
    else null
  end;

  update public.members
  set
    start_date = v_start,
    end_date = v_end,
    membership_history = coalesce(v_existing.membership_history, '[]'::jsonb) || jsonb_build_array(
      jsonb_build_object(
        'startDate', v_start,
        'endDate', v_end,
        'months', v_months,
        'note', 'Perpanjang'
      )
    )
  where id = p_member_id;

  v_items := jsonb_build_array(
    jsonb_build_object(
      'name', 'Perpanjang Membership (' || v_months || ' Bulan)',
      'qty', v_months,
      'price', v_price
    )
  );

  insert into public.transactions (
    receipt_no,
    category,
    customer_name,
    member_id,
    visit_id,
    shift_id,
    payment_method,
    qris_proof_url,
    items,
    total_amount,
    recorded_by,
    recorded_by_name
  )
  values (
    private.generate_receipt_no(),
    'Membership',
    v_existing.name,
    v_existing.id,
    null,
    v_shift.id,
    p_payment_method,
    v_qris_url,
    v_items,
    v_total,
    v_uid,
    v_actor
  )
  returning * into v_tx;

  insert into public.membership_periods (
    member_id,
    action_type,
    months,
    start_date,
    end_date,
    price_per_month,
    total_amount,
    payment_method,
    transaction_id,
    recorded_by,
    recorded_by_name,
    notes
  )
  values (
    v_existing.id,
    'renew',
    v_months,
    v_start,
    v_end,
    v_price,
    v_total,
    p_payment_method,
    v_tx.id,
    v_uid,
    v_actor,
    v_clean_notes
  )
  returning * into v_period;

  return jsonb_build_object(
    'transaction', to_jsonb(v_tx),
    'period', to_jsonb(v_period)
  );
end;
$$;

revoke execute on function public.create_walkin_atomic(text, integer, text, text) from public, anon;
grant execute on function public.create_walkin_atomic(text, integer, text, text) to authenticated;

revoke execute on function public.create_member_atomic(text, text, text, text, timestamptz, timestamptz, integer, text, text) from public, anon;
grant execute on function public.create_member_atomic(text, text, text, text, timestamptz, timestamptz, integer, text, text) to authenticated;

revoke execute on function public.renew_member_atomic(uuid, timestamptz, timestamptz, integer, text, text, text) from public, anon;
grant execute on function public.renew_member_atomic(uuid, timestamptz, timestamptz, integer, text, text, text) to authenticated;
