-- Block restoring deleted Membership transactions from Trash so revenue cannot be doubled
-- after a renewal period was reverted or replaced.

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
    if v_tx.category = 'Membership' then
      raise exception 'Transaksi Membership yang sudah dihapus hanya disimpan sebagai arsip dan tidak dapat dipulihkan. Silakan buat perpanjangan baru di tab Member.';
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

  else
    raise exception 'Tipe item tidak valid.';
  end if;

  perform set_config('app.bypass_tx_guard', 'off', true);
  return true;
end;
$function$;
