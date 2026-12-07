-- Fix #1: Remove duplicate manual POS stock restore/re-deduct loops in soft-delete/restore RPCs
--         (public.transactions already has trigger trg_voided_sale_stock -> private.sync_voided_sale_stock)
-- Fix #4: Unify direct delete window to 8 hours for all staff deletions (visits, transactions, membership, member_visits, cashier_expenses)

create or replace function public.delete_cashier_expense(
  p_id uuid,
  p_reason text default ''
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_actor text;
  v_row public.cashier_expenses%rowtype;
  v_now timestamptz := now();
  v_reason text := coalesce(nullif(btrim(coalesce(p_reason, '')), ''), 'Dihapus');
begin
  if not (select private.is_active_staff()) then
    raise exception 'Akses ditolak: akun staf tidak aktif.';
  end if;

  select * into v_row
  from public.cashier_expenses
  where id = p_id and deleted_at is null
  for update;

  if not found then
    raise exception 'Pengeluaran kasir tidak ditemukan atau sudah dihapus.';
  end if;

  if not (select private.is_owner())
     and not (select private.has_permission('edit_transactions'))
     and v_row.created_at <= (v_now - interval '8 hours') then
    raise exception 'Batas hapus langsung sudah lewat. Hubungi Owner.';
  end if;

  v_actor := private.lookup_staff_display_name(v_uid);

  update public.cashier_expenses
  set deleted_at = v_now,
      deleted_by = v_uid,
      deleted_by_name = v_actor,
      delete_reason = v_reason
  where id = p_id;

  return true;
end;
$function$;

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
  reason text := coalesce(nullif(btrim(p_reason), ''), 'Dihapus Staff');
  unrestricted boolean;
  target_visit public.visits;
  target_tx public.transactions;
  target_member_visit public.member_visits;
  v_is_renew boolean;
  v_period_id uuid;
  v_prev_end timestamptz;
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

    if target_tx.category = 'Membership' then
      v_is_renew := coalesce(target_tx.items->0->>'name', '') ilike '%perpanjang%';

      if not v_is_renew and target_tx.member_id is not null then
        if exists (
          select 1 from public.membership_periods
          where member_id = target_tx.member_id and action_type = 'renew'
        ) then
          raise exception 'Member sudah memiliki perpanjangan. Hapus transaksi perpanjangan terlebih dahulu.';
        end if;
        delete from public.transactions where member_id = target_tx.member_id;
        delete from public.members where id = target_tx.member_id;
      else
        update public.transactions
        set deleted_at = deleted_time, deleted_by = actor_id, deleted_by_name = actor_name, delete_reason = reason
        where id = p_target_id;

        if v_is_renew and target_tx.member_id is not null then
          select mp.id into v_period_id
          from public.membership_periods mp
          where mp.member_id = target_tx.member_id
            and mp.action_type = 'renew'
          order by abs(extract(epoch from (mp.created_at - target_tx.created_at))) asc
          limit 1;

          if v_period_id is not null then
            delete from public.membership_periods where id = v_period_id;
            select mp.end_date into v_prev_end
            from public.membership_periods mp
            where mp.member_id = target_tx.member_id
            order by mp.end_date desc
            limit 1;

            if v_prev_end is not null then
              perform set_config('app.bypass_member_guard', 'on', true);
              update public.members set end_date = v_prev_end where id = target_tx.member_id;
              perform set_config('app.bypass_member_guard', 'off', true);
            end if;
          end if;
        end if;
      end if;
    else
      -- Stock reversal is handled automatically by trigger trg_voided_sale_stock
      update public.transactions
      set deleted_at = deleted_time, deleted_by = actor_id, deleted_by_name = actor_name, delete_reason = reason
      where id = p_target_id;

      if target_tx.visit_id is not null then
        update public.visits
        set deleted_at = deleted_time, deleted_by = actor_id, deleted_by_name = actor_name, delete_reason = 'Terkait penghapusan transaksi'
        where id = target_tx.visit_id and deleted_at is null;
      end if;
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
  v_linked_tx_updated boolean := false;
  v_is_renew boolean;
  v_period_id uuid;
  v_prev_end timestamptz;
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

    if v_tx.category = 'Membership' then
      v_is_renew := coalesce(v_tx.items->0->>'name', '') ilike '%perpanjang%';

      if not v_is_renew and v_tx.member_id is not null then
        if exists (
          select 1 from public.membership_periods
          where member_id = v_tx.member_id and action_type = 'renew'
        ) then
          raise exception 'Member sudah memiliki perpanjangan. Hapus transaksi perpanjangan terlebih dahulu.';
        end if;
        delete from public.transactions where member_id = v_tx.member_id;
        delete from public.members where id = v_tx.member_id;
      else
        update public.transactions
        set deleted_at = v_now, deleted_by = v_uid, deleted_by_name = v_actor,
            delete_reason = coalesce(nullif(v_clean_reason, ''), nullif(delete_reason, ''), 'Dihapus Owner')
        where id = p_target_id;

        if v_is_renew and v_tx.member_id is not null then
          select mp.id into v_period_id
          from public.membership_periods mp
          where mp.member_id = v_tx.member_id
            and mp.action_type = 'renew'
          order by abs(extract(epoch from (mp.created_at - v_tx.created_at))) asc
          limit 1;

          if v_period_id is not null then
            delete from public.membership_periods where id = v_period_id;
            select mp.end_date into v_prev_end
            from public.membership_periods mp
            where mp.member_id = v_tx.member_id
            order by mp.end_date desc
            limit 1;

            if v_prev_end is not null then
              perform set_config('app.bypass_member_guard', 'on', true);
              update public.members set end_date = v_prev_end where id = v_tx.member_id;
              perform set_config('app.bypass_member_guard', 'off', true);
            end if;
          end if;
        end if;
      end if;
    else
      -- Stock reversal is handled automatically by trigger trg_voided_sale_stock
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

    -- Stock re-deduction is handled automatically by trigger trg_voided_sale_stock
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

  else
    raise exception 'Tipe item tidak valid.';
  end if;

  perform set_config('app.bypass_tx_guard', 'off', true);
  return true;
end;
$function$;
