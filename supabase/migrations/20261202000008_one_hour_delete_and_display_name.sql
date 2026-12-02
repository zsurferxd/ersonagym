-- 1. Strip (@username) from staff display name helper & existing records
create or replace function private.lookup_staff_display_name(p_uid uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  if p_uid is null then
    return '';
  end if;

  select coalesce(nullif(btrim(pr.full_name), ''), pr.username, '')
  into v_name
  from public.profiles pr
  where pr.id = p_uid;

  return coalesce(v_name, '');
end;
$$;

update public.visits
set
  recorded_by_name = regexp_replace(recorded_by_name, '\s*\(@[^)]+\)\s*$', ''),
  deleted_by_name = regexp_replace(deleted_by_name, '\s*\(@[^)]+\)\s*$', '')
where recorded_by_name ~ '\(@[^)]+\)\s*$'
   or deleted_by_name ~ '\(@[^)]+\)\s*$';

update public.transactions
set
  recorded_by_name = regexp_replace(recorded_by_name, '\s*\(@[^)]+\)\s*$', ''),
  deleted_by_name = regexp_replace(deleted_by_name, '\s*\(@[^)]+\)\s*$', '')
where recorded_by_name ~ '\(@[^)]+\)\s*$'
   or deleted_by_name ~ '\(@[^)]+\)\s*$';

update public.ledger_entries
set
  recorded_by_name = regexp_replace(recorded_by_name, '\s*\(@[^)]+\)\s*$', ''),
  deleted_by_name = regexp_replace(deleted_by_name, '\s*\(@[^)]+\)\s*$', '')
where recorded_by_name ~ '\(@[^)]+\)\s*$'
   or deleted_by_name ~ '\(@[^)]+\)\s*$';

update public.member_visits
set
  recorded_by_name = regexp_replace(recorded_by_name, '\s*\(@[^)]+\)\s*$', ''),
  deleted_by_name = regexp_replace(deleted_by_name, '\s*\(@[^)]+\)\s*$', '')
where recorded_by_name ~ '\(@[^)]+\)\s*$'
   or deleted_by_name ~ '\(@[^)]+\)\s*$';

update public.members
set created_by_name = regexp_replace(created_by_name, '\s*\(@[^)]+\)\s*$', '')
where created_by_name ~ '\(@[^)]+\)\s*$';

update public.membership_periods
set recorded_by_name = regexp_replace(recorded_by_name, '\s*\(@[^)]+\)\s*$', '')
where recorded_by_name ~ '\(@[^)]+\)\s*$';

update public.deletion_requests
set
  requested_by_name = regexp_replace(requested_by_name, '\s*\(@[^)]+\)\s*$', ''),
  reviewed_by_name = regexp_replace(coalesce(reviewed_by_name, ''), '\s*\(@[^)]+\)\s*$', '')
where requested_by_name ~ '\(@[^)]+\)\s*$'
   or coalesce(reviewed_by_name, '') ~ '\(@[^)]+\)\s*$';

-- 2. Allow 'member_visit' in deletion_requests.target_type
alter table public.deletion_requests
  drop constraint if exists deletion_requests_target_type_check;

alter table public.deletion_requests
  add constraint deletion_requests_target_type_check
  check (target_type in ('visit', 'transaction', 'member_visit'));

-- 3. Update owner_soft_delete_item to support 'member_visit'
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

-- 4. Staff 1-hour direct soft-delete RPC
create or replace function public.staff_soft_delete_recent_item(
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
  v_tx public.transactions%rowtype;
  v_member_visit public.member_visits%rowtype;
  v_linked_tx_updated boolean := false;
begin
  if not (select private.is_active_staff()) then
    raise exception 'Akses ditolak: akun staff tidak aktif.';
  end if;

  if (select private.is_owner()) then
    return public.owner_soft_delete_item(p_target_type, p_target_id, p_reason);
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

    if v_visit.visited_at <= (v_now - interval '1 hour') then
      raise exception 'Batas hapus langsung 1 jam sudah lewat. Ajukan permintaan hapus ke Owner.';
    end if;

    update public.visits
    set
      deleted_at = v_now,
      deleted_by = v_uid,
      deleted_by_name = v_actor,
      delete_reason = coalesce(nullif(v_clean_reason, ''), 'Dihapus Staff (< 1 jam)')
    where id = p_target_id;

    update public.transactions
    set
      deleted_at = v_now,
      deleted_by = v_uid,
      deleted_by_name = v_actor,
      delete_reason = coalesce(nullif(v_clean_reason, ''), 'Terkait penghapusan kunjungan (< 1 jam)')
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
        delete_reason = coalesce(nullif(v_clean_reason, ''), 'Terkait penghapusan kunjungan (< 1 jam)')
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
    select * into v_tx
    from public.transactions t
    where t.id = p_target_id
      and t.deleted_at is null
    for update;

    if not found then
      raise exception 'Transaksi tidak ditemukan atau sudah di tong sampah.';
    end if;

    if v_tx.created_at <= (v_now - interval '1 hour') then
      raise exception 'Batas hapus langsung 1 jam sudah lewat. Ajukan permintaan hapus ke Owner.';
    end if;

    update public.transactions
    set
      deleted_at = v_now,
      deleted_by = v_uid,
      deleted_by_name = v_actor,
      delete_reason = coalesce(nullif(v_clean_reason, ''), 'Dihapus Staff (< 1 jam)')
    where id = p_target_id;

    if v_tx.visit_id is not null then
      update public.visits
      set
        deleted_at = v_now,
        deleted_by = v_uid,
        deleted_by_name = v_actor,
        delete_reason = coalesce(nullif(v_clean_reason, ''), 'Terkait penghapusan transaksi (< 1 jam)')
      where id = v_tx.visit_id
        and deleted_at is null;
    end if;

  elsif p_target_type = 'member_visit' then
    select * into v_member_visit
    from public.member_visits mv
    where mv.id = p_target_id
      and mv.deleted_at is null
    for update;

    if not found then
      raise exception 'Kunjungan member tidak ditemukan atau sudah di tong sampah.';
    end if;

    if v_member_visit.visited_at <= (v_now - interval '1 hour') then
      raise exception 'Batas hapus langsung 1 jam sudah lewat. Ajukan permintaan hapus ke Owner.';
    end if;

    update public.member_visits
    set
      deleted_at = v_now,
      deleted_by = v_uid,
      deleted_by_name = v_actor,
      delete_reason = coalesce(nullif(v_clean_reason, ''), 'Dihapus Staff (< 1 jam)')
    where id = p_target_id;
  else
    raise exception 'Tipe data target tidak valid.';
  end if;

  return true;
end;
$$;

revoke execute on function public.staff_soft_delete_recent_item(text, uuid, text) from public, anon;
grant execute on function public.staff_soft_delete_recent_item(text, uuid, text) to authenticated;

-- 5. Update owner_restore_deleted_item to support 'member_visit'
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
  else
    raise exception 'Tipe item tidak valid.';
  end if;

  return true;
end;
$$;
