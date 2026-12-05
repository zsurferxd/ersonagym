create or replace function public.staff_soft_delete_recent_item(
  p_target_type text, p_target_id uuid, p_reason text default ''
) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  actor_id uuid := auth.uid();
  actor_name text;
  deleted_time timestamptz := now();
  cutoff timestamptz := deleted_time - interval '1 hour';
  reason text := coalesce(nullif(btrim(p_reason), ''), 'Dihapus Staff');
  unrestricted boolean;
  target_visit public.visits;
  target_tx public.transactions;
  target_member_visit public.member_visits;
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
    select * into target_visit from public.visits
    where id = p_target_id and deleted_at is null for update;
    if not found then
      raise exception 'Riwayat kunjungan tidak ditemukan atau sudah di tong sampah.';
    end if;
    if not unrestricted and target_visit.visited_at <= cutoff then
      raise exception 'Batas hapus langsung 1 jam sudah lewat. Ajukan permintaan hapus ke Owner.';
    end if;

    update public.visits set deleted_at = deleted_time, deleted_by = actor_id,
      deleted_by_name = actor_name, delete_reason = reason where id = p_target_id;
    update public.transactions set deleted_at = deleted_time, deleted_by = actor_id,
      deleted_by_name = actor_name, delete_reason = 'Terkait penghapusan kunjungan'
      where visit_id = p_target_id and deleted_at is null;

    if not found then
      update public.transactions set visit_id = p_target_id, deleted_at = deleted_time,
        deleted_by = actor_id, deleted_by_name = actor_name, delete_reason = 'Terkait penghapusan kunjungan'
      where id = (
        select t.id from public.transactions t
        where t.visit_id is null and t.deleted_at is null and t.category = 'Tiket Harian'
          and t.total_amount = target_visit.total_amount
          and abs(extract(epoch from (t.created_at - target_visit.visited_at))) <= 10
        order by abs(extract(epoch from (t.created_at - target_visit.visited_at)))
        limit 1
      );
    end if;
  elsif p_target_type = 'transaction' then
    select * into target_tx from public.transactions
    where id = p_target_id and deleted_at is null for update;
    if not found then
      raise exception 'Transaksi tidak ditemukan atau sudah di tong sampah.';
    end if;
    if not unrestricted and target_tx.created_at <= cutoff then
      raise exception 'Batas hapus langsung 1 jam sudah lewat. Ajukan permintaan hapus ke Owner.';
    end if;

    update public.transactions set deleted_at = deleted_time, deleted_by = actor_id,
      deleted_by_name = actor_name, delete_reason = reason where id = p_target_id;
    if target_tx.visit_id is not null then
      update public.visits set deleted_at = deleted_time, deleted_by = actor_id,
        deleted_by_name = actor_name, delete_reason = 'Terkait penghapusan transaksi'
        where id = target_tx.visit_id and deleted_at is null;
    end if;
  elsif p_target_type = 'member_visit' then
    select * into target_member_visit from public.member_visits
    where id = p_target_id and deleted_at is null for update;
    if not found then
      raise exception 'Kunjungan member tidak ditemukan atau sudah di tong sampah.';
    end if;
    if not unrestricted and target_member_visit.visited_at <= cutoff then
      raise exception 'Batas hapus langsung 1 jam sudah lewat. Ajukan permintaan hapus ke Owner.';
    end if;

    update public.member_visits set deleted_at = deleted_time, deleted_by = actor_id,
      deleted_by_name = actor_name, delete_reason = reason where id = p_target_id;
  else
    raise exception 'Tipe data target tidak valid.';
  end if;

  perform set_config('app.bypass_tx_guard', 'off', true);
  return true;
end;
$$;

drop function private.staff_soft_delete_recent_item(text, uuid, text);
