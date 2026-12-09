-- Decouple Membership transaction delete/restore from member records & durations,
-- extend member deletion window to 5 days, and add 5-day renewal period deletion RPC.

create or replace function public.staff_soft_delete_recent_item(
  p_target_type text,
  p_target_id uuid,
  p_reason text default ''::text
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  actor_id uuid := auth.uid();
  actor_name text;
  deleted_time timestamptz := now();
  cutoff_8h timestamptz := deleted_time - interval '8 hours';
  cutoff_24h timestamptz := deleted_time - interval '24 hours';
  reason text := coalesce(nullif(btrim(p_reason), ''), 'Dihapus Staff');
  unrestricted boolean;
  target_visit public.visits;
  target_tx public.transactions;
  target_member_visit public.member_visits;
  target_inv public.inventory_items;
begin
  if not private.is_active_staff() then
    raise exception 'Akses ditolak: akun staff tidak aktif.';
  end if;
  if private.is_owner() then
    return public.owner_soft_delete_item(p_target_type, p_target_id, p_reason);
  end if;

  unrestricted := private.has_permission('edit_transactions');
  actor_name := private.lookup_staff_display_name(actor_id);
  perform set_config('app.bypass_tx_guard', 'on', true);

  if p_target_type = 'visit' then
    select * into target_visit from public.visits where id = p_target_id and deleted_at is null for update;
    if not found then
      raise exception 'Riwayat kunjungan tidak ditemukan atau sudah di tong sampah.';
    end if;
    if not unrestricted and target_visit.visited_at <= cutoff_8h then
      raise exception 'Batas hapus langsung sudah lewat. Ajukan permintaan hapus ke Owner.';
    end if;
    update public.visits
    set deleted_at = deleted_time, deleted_by = actor_id, deleted_by_name = actor_name, delete_reason = reason
    where id = p_target_id;
    update public.transactions
    set deleted_at = deleted_time, deleted_by = actor_id, deleted_by_name = actor_name, delete_reason = 'Terkait penghapusan kunjungan'
    where visit_id = p_target_id and deleted_at is null;
    if not found then
      update public.transactions
      set visit_id = p_target_id, deleted_at = deleted_time, deleted_by = actor_id, deleted_by_name = actor_name, delete_reason = 'Terkait penghapusan kunjungan'
      where id = (
        select t.id from public.transactions t
        where t.visit_id is null and t.deleted_at is null
          and t.category = 'Tiket Harian'
          and t.total_amount = target_visit.total_amount
          and abs(extract(epoch from (t.created_at - target_visit.visited_at))) <= 10
        order by abs(extract(epoch from (t.created_at - target_visit.visited_at)))
        limit 1
      );
    end if;

  elsif p_target_type = 'transaction' then
    select * into target_tx from public.transactions where id = p_target_id and deleted_at is null for update;
    if not found then
      raise exception 'Transaksi tidak ditemukan atau sudah di tong sampah.';
    end if;
    if not unrestricted and target_tx.created_at <= cutoff_8h then
      raise exception 'Batas hapus langsung sudah lewat. Ajukan permintaan hapus ke Owner.';
    end if;

    update public.transactions
    set deleted_at = deleted_time, deleted_by = actor_id, deleted_by_name = actor_name, delete_reason = reason
    where id = p_target_id;

    if target_tx.visit_id is not null then
      update public.visits
      set deleted_at = deleted_time, deleted_by = actor_id, deleted_by_name = actor_name, delete_reason = 'Terkait penghapusan transaksi'
      where id = target_tx.visit_id and deleted_at is null;
    end if;

  elsif p_target_type = 'member_visit' then
    select * into target_member_visit from public.member_visits where id = p_target_id and deleted_at is null for update;
    if not found then
      raise exception 'Kunjungan member tidak ditemukan atau sudah di tong sampah.';
    end if;
    if not unrestricted and target_member_visit.visited_at <= cutoff_8h then
      raise exception 'Batas hapus langsung sudah lewat. Ajukan permintaan hapus ke Owner.';
    end if;
    update public.member_visits
    set deleted_at = deleted_time, deleted_by = actor_id, deleted_by_name = actor_name, delete_reason = reason
    where id = p_target_id;

  elsif p_target_type = 'inventory_item' then
    select * into target_inv from public.inventory_items where id = p_target_id and deleted_at is null for update;
    if not found then
      raise exception 'Barang stok tidak ditemukan atau sudah di tong sampah.';
    end if;
    if target_inv.is_active then
      raise exception 'Nonaktifkan barang terlebih dahulu sebelum menghapus.';
    end if;
    if not unrestricted and target_inv.created_at <= cutoff_24h then
      raise exception 'Batas hapus langsung sudah lewat. Ajukan permintaan hapus ke Owner.';
    end if;

    update public.inventory_items
    set is_active = false,
        deleted_at = deleted_time,
        deleted_by = actor_id,
        deleted_by_name = actor_name,
        delete_reason = reason
    where id = p_target_id;

    if target_inv.pos_item_id is not null then
      update public.pos_items
      set is_active = false
      where id = target_inv.pos_item_id;
    end if;

  else
    raise exception 'Tipe data target tidak valid.';
  end if;

  perform set_config('app.bypass_tx_guard', 'off', true);
  return true;
end;
$function$;

create or replace function public.owner_soft_delete_item(
  p_target_type text,
  p_target_id uuid,
  p_reason text default ''::text
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_actor text;
  v_clean_reason text := btrim(coalesce(p_reason, ''));
  v_now timestamptz := now();
  v_visit public.visits%rowtype;
  v_tx public.transactions%rowtype;
  v_inv public.inventory_items%rowtype;
  v_linked_tx_updated boolean := false;
begin
  if not (select private.is_owner()) then
    raise exception 'Akses ditolak: hanya Owner yang dapat memindahkan riwayat ke tong sampah.';
  end if;

  v_actor := private.lookup_staff_display_name(v_uid);
  perform set_config('app.bypass_tx_guard', 'on', true);

  if p_target_type = 'visit' then
    select * into v_visit from public.visits v where v.id = p_target_id and v.deleted_at is null for update;
    if not found then
      raise exception 'Riwayat kunjungan tidak ditemukan atau sudah di tong sampah.';
    end if;
    update public.visits
    set deleted_at = v_now, deleted_by = v_uid, deleted_by_name = v_actor,
        delete_reason = coalesce(nullif(v_clean_reason, ''), nullif(delete_reason, ''), 'Dihapus Owner')
    where id = p_target_id;
    update public.transactions
    set deleted_at = v_now, deleted_by = v_uid, deleted_by_name = v_actor,
        delete_reason = coalesce(nullif(v_clean_reason, ''), 'Terkait penghapusan kunjungan')
    where visit_id = p_target_id and deleted_at is null;
    v_linked_tx_updated := found;
    if not v_linked_tx_updated then
      update public.transactions
      set visit_id = p_target_id, deleted_at = v_now, deleted_by = v_uid, deleted_by_name = v_actor,
          delete_reason = coalesce(nullif(v_clean_reason, ''), 'Terkait penghapusan kunjungan')
      where id = (
        select t.id from public.transactions t
        where t.visit_id is null and t.deleted_at is null
          and t.category = 'Tiket Harian'
          and t.total_amount = v_visit.total_amount
          and abs(extract(epoch from (t.created_at - v_visit.visited_at))) <= 10
        order by abs(extract(epoch from (t.created_at - v_visit.visited_at))) asc
        limit 1
      );
    end if;

  elsif p_target_type = 'transaction' then
    select * into v_tx from public.transactions t where t.id = p_target_id and t.deleted_at is null for update;
    if not found then
      raise exception 'Transaksi tidak ditemukan atau sudah di tong sampah.';
    end if;

    update public.transactions
    set deleted_at = v_now, deleted_by = v_uid, deleted_by_name = v_actor,
        delete_reason = coalesce(nullif(v_clean_reason, ''), nullif(delete_reason, ''), 'Dihapus Owner')
    where id = p_target_id;

    if v_tx.visit_id is not null then
      update public.visits
      set deleted_at = v_now, deleted_by = v_uid, deleted_by_name = v_actor,
          delete_reason = coalesce(nullif(v_clean_reason, ''), 'Terkait penghapusan transaksi')
      where id = v_tx.visit_id and deleted_at is null;
    end if;

  elsif p_target_type = 'member_visit' then
    update public.member_visits
    set deleted_at = v_now, deleted_by = v_uid, deleted_by_name = v_actor,
        delete_reason = coalesce(nullif(v_clean_reason, ''), nullif(delete_reason, ''), 'Dihapus Owner')
    where id = p_target_id and deleted_at is null;
    if not found then
      raise exception 'Kunjungan member tidak ditemukan atau sudah di tong sampah.';
    end if;

  elsif p_target_type = 'ledger_entry' then
    update public.ledger_entries
    set deleted_at = v_now, deleted_by = v_uid, deleted_by_name = v_actor,
        delete_reason = coalesce(nullif(v_clean_reason, ''), nullif(delete_reason, ''), 'Dihapus Owner dari Buku Kas')
    where id = p_target_id and deleted_at is null;
    if not found then
      raise exception 'Catatan kas tidak ditemukan atau sudah di tong sampah.';
    end if;

  elsif p_target_type = 'inventory_item' then
    select * into v_inv from public.inventory_items where id = p_target_id and deleted_at is null for update;
    if not found then
      raise exception 'Barang stok tidak ditemukan atau sudah di tong sampah.';
    end if;

    update public.inventory_items
    set is_active = false,
        deleted_at = v_now,
        deleted_by = v_uid,
        deleted_by_name = v_actor,
        delete_reason = coalesce(nullif(v_clean_reason, ''), nullif(delete_reason, ''), 'Dihapus Owner')
    where id = p_target_id;

    if v_inv.pos_item_id is not null then
      update public.pos_items
      set is_active = false
      where id = v_inv.pos_item_id;
    end if;

  else
    raise exception 'Tipe data target tidak valid.';
  end if;

  update public.deletion_requests
  set status = 'approved',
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
$function$;

create or replace function public.owner_restore_deleted_item(
  p_target_type text,
  p_target_id uuid
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_tx public.transactions%rowtype;
begin
  if not (select private.is_owner()) then
    raise exception 'Akses ditolak: hanya Owner yang dapat memulihkan data dari tong sampah.';
  end if;

  perform set_config('app.bypass_tx_guard', 'on', true);

  if p_target_type = 'visit' then
    update public.visits
    set deleted_at = null, deleted_by = null, deleted_by_name = '', delete_reason = ''
    where id = p_target_id and deleted_at is not null;
    if not found then
      raise exception 'Item kunjungan di tong sampah tidak ditemukan.';
    end if;
    update public.transactions
    set deleted_at = null, deleted_by = null, deleted_by_name = '', delete_reason = ''
    where visit_id = p_target_id and deleted_at is not null;

  elsif p_target_type = 'transaction' then
    select * into v_tx from public.transactions where id = p_target_id and deleted_at is not null for update;
    if not found then
      raise exception 'Item transaksi di tong sampah tidak ditemukan.';
    end if;

    update public.transactions
    set deleted_at = null, deleted_by = null, deleted_by_name = '', delete_reason = ''
    where id = p_target_id;

    if v_tx.visit_id is not null then
      update public.visits
      set deleted_at = null, deleted_by = null, deleted_by_name = '', delete_reason = ''
      where id = v_tx.visit_id and deleted_at is not null;
    end if;

  elsif p_target_type = 'member_visit' then
    update public.member_visits
    set deleted_at = null, deleted_by = null, deleted_by_name = '', delete_reason = ''
    where id = p_target_id and deleted_at is not null;
    if not found then
      raise exception 'Kunjungan member di tong sampah tidak ditemukan.';
    end if;

  elsif p_target_type = 'ledger_entry' then
    update public.ledger_entries
    set deleted_at = null, deleted_by = null, deleted_by_name = '', delete_reason = ''
    where id = p_target_id and deleted_at is not null;
    if not found then
      raise exception 'Catatan kas di tong sampah tidak ditemukan.';
    end if;

  elsif p_target_type = 'inventory_item' then
    update public.inventory_items
    set deleted_at = null, deleted_by = null, deleted_by_name = '', delete_reason = ''
    where id = p_target_id and deleted_at is not null;
    if not found then
      raise exception 'Barang stok di tong sampah tidak ditemukan.';
    end if;

  else
    raise exception 'Tipe item tidak valid.';
  end if;

  perform set_config('app.bypass_tx_guard', 'off', true);
  return true;
end;
$function$;

create or replace function public.delete_new_member_atomic(p_member_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  m public.members;
begin
  if not private.has_permission('edit_members') then
    raise exception 'Izin edit member diperlukan.';
  end if;
  select * into strict m from public.members where id = p_member_id for update;
  if m.created_at <= clock_timestamp() - interval '5 days' then
    raise exception 'Batas hapus member 5 hari telah habis.';
  end if;

  perform set_config('app.bypass_tx_guard', 'on', true);
  update public.transactions
  set member_id = null
  where member_id = m.id;

  delete from public.members where id = m.id;
  perform set_config('app.bypass_tx_guard', 'off', true);
end
$function$;

create or replace function public.delete_membership_period_atomic(p_period_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_period public.membership_periods;
  v_remaining_count integer;
  v_prev_end timestamptz;
begin
  if not private.has_permission('edit_members') then
    raise exception 'Izin edit member diperlukan.';
  end if;

  select * into v_period
  from public.membership_periods
  where id = p_period_id
  for update;

  if not found then
    raise exception 'Riwayat perpanjangan tidak ditemukan.';
  end if;

  if v_period.action_type <> 'renew' then
    raise exception 'Hanya riwayat perpanjangan yang bisa dihapus. Untuk member baru gunakan Hapus Member (<5 Hari).';
  end if;

  if v_period.created_at <= clock_timestamp() - interval '5 days' then
    raise exception 'Batas hapus perpanjangan 5 hari telah habis.';
  end if;

  select count(*)::integer into v_remaining_count
  from public.membership_periods
  where member_id = v_period.member_id
    and id <> p_period_id;

  if v_remaining_count < 1 then
    raise exception 'Member harus memiliki minimal 1 periode aktif.';
  end if;

  delete from public.membership_periods where id = p_period_id;

  select mp.end_date into v_prev_end
  from public.membership_periods mp
  where mp.member_id = v_period.member_id
  order by mp.end_date desc
  limit 1;

  if v_prev_end is not null then
    perform set_config('app.bypass_member_guard', 'on', true);
    update public.members
    set end_date = v_prev_end
    where id = v_period.member_id;
    perform set_config('app.bypass_member_guard', 'off', true);
  end if;

  return v_prev_end;
end;
$function$;

REVOKE ALL ON FUNCTION public.delete_membership_period_atomic(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_membership_period_atomic(uuid) TO authenticated;
