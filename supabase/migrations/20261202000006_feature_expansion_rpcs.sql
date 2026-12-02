-- Costa Gym Feature Expansion (Part 2: RPCs for Privacy Card, Soft-Delete, Restore, Requests & 24h Period Correction)

-- 1. Public Member Card RPC (Privacy: NO photo_url on digital member card)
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
    'start_date', v_row.start_date,
    'end_date', v_row.end_date
  );
end;
$$;

-- 2. Update record_member_visit_by_token to filter deleted_at is null & fill recorded_by_name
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
  v_uid uuid := (select auth.uid());
  v_actor_name text;
begin
  if not (select private.is_active_staff()) then
    raise exception 'Akses ditolak: akun staf tidak aktif atau belum login.';
  end if;

  if v_raw = '' then
    return jsonb_build_object('status', 'not_found', 'member', null, 'visit', null, 'total_visits', 0);
  end if;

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
  where mv.member_id = v_member.id
    and mv.deleted_at is null;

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
    and mv.deleted_at is null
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
        'method', v_latest.method,
        'recorded_by_name', v_latest.recorded_by_name
      )
    );
  end if;

  v_actor_name := private.lookup_staff_display_name(v_uid);

  insert into public.member_visits (member_id, method, recorded_by, recorded_by_name)
  values (v_member.id, v_method, v_uid, v_actor_name)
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
      'method', v_inserted.method,
      'recorded_by_name', v_inserted.recorded_by_name
    )
  );
end;
$$;

-- 3. Update close_active_shift so soft-deleted transactions are excluded from totals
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

  perform set_config('app.bypass_tx_guard', 'on', true);

  update public.transactions
  set shift_id = v_shift.id
  where shift_id is null
    and deleted_at is null
    and created_at >= v_shift.opened_at
    and created_at <= v_now;

  select
    coalesce(sum(case when t.payment_method = 'Tunai' then t.total_amount else 0 end), 0)::integer,
    coalesce(sum(case when t.payment_method = 'QRIS' then t.total_amount else 0 end), 0)::integer,
    coalesce(sum(case when t.payment_method = 'Transfer' then t.total_amount else 0 end), 0)::integer
  into v_cash, v_qris, v_transfer
  from public.transactions t
  where t.shift_id = v_shift.id
    and t.deleted_at is null;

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

-- 4. Soft-Delete, Review Request, & Trash Restore RPCs (Owner Only)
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

    -- Fallback for legacy walk-in visits recorded before visit_id foreign key existed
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

  return true;
end;
$$;

create or replace function public.owner_review_deletion_request(
  p_request_id uuid,
  p_decision text,
  p_review_notes text default ''
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req public.deletion_requests%rowtype;
  v_uid uuid := (select auth.uid());
  v_actor text;
  v_now timestamptz := now();
begin
  if not (select private.is_owner()) then
    raise exception 'Akses ditolak: hanya Owner yang dapat memproses permintaan hapus.';
  end if;

  select *
  into v_req
  from public.deletion_requests dr
  where dr.id = p_request_id
    and dr.status = 'pending'
  for update;

  if not found then
    raise exception 'Permintaan hapus tidak ditemukan atau sudah diproses.';
  end if;

  v_actor := private.lookup_staff_display_name(v_uid);

  if p_decision = 'approved' then
    perform public.owner_soft_delete_item(v_req.target_type, v_req.target_id, v_req.reason);
    update public.deletion_requests
    set
      reviewed_by = v_uid,
      reviewed_by_name = v_actor,
      review_notes = btrim(coalesce(p_review_notes, '')),
      reviewed_at = v_now
    where id = p_request_id;
  elsif p_decision = 'rejected' then
    update public.deletion_requests
    set
      status = 'rejected',
      reviewed_by = v_uid,
      reviewed_by_name = v_actor,
      review_notes = btrim(coalesce(p_review_notes, '')),
      reviewed_at = v_now
    where id = p_request_id;
  else
    raise exception 'Keputusan tidak valid (harus approved atau rejected).';
  end if;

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
  else
    raise exception 'Tipe item tidak valid.';
  end if;

  return true;
end;
$$;

revoke execute on function public.owner_soft_delete_item(text, uuid, text) from public, anon;
grant execute on function public.owner_soft_delete_item(text, uuid, text) to authenticated;

revoke execute on function public.owner_review_deletion_request(uuid, text, text) from public, anon;
grant execute on function public.owner_review_deletion_request(uuid, text, text) to authenticated;

revoke execute on function public.owner_restore_deleted_item(text, uuid) from public, anon;
grant execute on function public.owner_restore_deleted_item(text, uuid) to authenticated;

-- 5. 24-Hour Member Period Correction & Retention Timestamp Touch RPCs
create or replace function public.correct_new_member_period(
  p_member_id uuid,
  p_months integer,
  p_start_date timestamptz,
  p_end_date timestamptz
)
returns public.members
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member public.members%rowtype;
  v_months integer := greatest(1, coalesce(p_months, 1));
  v_price integer := 175000;
  v_uid uuid := (select auth.uid());
  v_actor text;
  v_latest_period public.membership_periods%rowtype;
begin
  if not (select private.has_permission('edit_members')) then
    raise exception 'Akses ditolak: izin edit_members diperlukan untuk koreksi masa aktif.';
  end if;

  select *
  into v_member
  from public.members m
  where m.id = p_member_id
  for update;

  if not found then
    raise exception 'Data member tidak ditemukan.';
  end if;

  if v_member.created_at <= (now() - interval '24 hours') then
    raise exception 'Batas koreksi 1x24 jam telah habis. Masa aktif member sudah terkunci.';
  end if;

  select coalesce(s.member_monthly_price, 175000)
  into v_price
  from public.settings s
  where s.id = 1;

  v_actor := private.lookup_staff_display_name(v_uid);

  perform set_config('app.bypass_member_guard', 'on', true);
  perform set_config('app.bypass_tx_guard', 'on', true);

  update public.members
  set
    start_date = p_start_date,
    end_date = p_end_date
  where id = p_member_id
  returning * into v_member;

  select *
  into v_latest_period
  from public.membership_periods mp
  where mp.member_id = p_member_id
  order by mp.created_at desc
  limit 1;

  if found then
    update public.membership_periods
    set
      months = v_months,
      start_date = p_start_date,
      end_date = p_end_date,
      total_amount = v_months * v_price,
      price_per_month = v_price,
      notes = 'Koreksi masa aktif (<24 jam) oleh ' || v_actor
    where id = v_latest_period.id;

    if v_latest_period.transaction_id is not null then
      update public.transactions
      set
        total_amount = v_months * v_price,
        items = jsonb_build_array(
          jsonb_build_object(
            'name', 'Membership Baru (' || v_months || ' Bulan)',
            'qty', v_months,
            'price', v_price
          )
        )
      where id = v_latest_period.transaction_id;
    end if;
  end if;

  return v_member;
end;
$$;

create or replace function public.touch_retention_cleanup()
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
begin
  if not (select private.is_active_staff()) then
    return null;
  end if;

  update public.settings
  set last_retention_cleanup_at = v_now
  where id = 1;

  return v_now;
end;
$$;

revoke execute on function public.correct_new_member_period(uuid, integer, timestamptz, timestamptz) from public, anon;
grant execute on function public.correct_new_member_period(uuid, integer, timestamptz, timestamptz) to authenticated;

revoke execute on function public.touch_retention_cleanup() from public, anon;
grant execute on function public.touch_retention_cleanup() to authenticated;
