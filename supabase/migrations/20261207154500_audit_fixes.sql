-- Audit fixes #3, #4, #5, #6, #7:
-- #3: Restore inventory stock on POS transaction soft-delete & re-deduct on owner restore
-- #4: Block direct soft-delete of Membership transactions (must use member detail delete/correction)
-- #5: Aggregate duplicate pos_item_id quantities in private.create_pos_sale_atomic before stock check
-- #6: Add soft-delete support to cashier_expenses + delete_cashier_expense RPC + filter in record_shift
-- #7: Check start_date (belum_aktif) in record_member_visit_by_token

-- #6: Soft-delete columns on cashier_expenses
alter table public.cashier_expenses
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid,
  add column if not exists deleted_by_name text not null default '',
  add column if not exists delete_reason text not null default '';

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
     and v_row.created_at <= (v_now - interval '1 hour') then
    raise exception 'Batas hapus langsung 1 jam sudah lewat. Hubungi Owner.';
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

revoke all on function public.delete_cashier_expense(uuid, text) from public, anon;
grant execute on function public.delete_cashier_expense(uuid, text) to authenticated;

-- #6: Update record_shift to ignore soft-deleted cashier_expenses
create or replace function public.record_shift(
  p_date date,
  p_start_time time without time zone,
  p_end_time time without time zone,
  p_opening_cash integer,
  p_actual_cash integer,
  p_notes text default ''::text
)
returns public.shifts
language plpgsql
security definer
set search_path to ''
as $function$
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
  if not private.is_active_staff() then
    raise exception 'Akses ditolak.';
  end if;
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
    where deleted_at is null
      and status = 'closed'
      and opened_at < v_end
      and closed_at > v_start
  ) then
    raise exception 'Sudah ada catatan shift pada rentang jam tersebut.';
  end if;

  select
    coalesce(sum(case when payment_method = 'Tunai' then total_amount else 0 end), 0)::integer,
    coalesce(sum(case when payment_method = 'QRIS' then total_amount else 0 end), 0)::integer,
    coalesce(sum(case when payment_method = 'Transfer' then total_amount else 0 end), 0)::integer
  into v_cash, v_qris, v_transfer
  from public.transactions
  where deleted_at is null
    and created_at >= v_start
    and created_at < v_end;

  select coalesce(sum(amount), 0)::integer
  into v_expense
  from public.cashier_expenses
  where deleted_at is null
    and payment_method = 'Tunai'
    and created_at >= v_start
    and created_at < v_end;

  v_expected := p_opening_cash + v_cash - v_expense;

  select pr.full_name into v_name from public.profiles pr where pr.id = v_uid limit 1;

  insert into public.shifts(
    cashier_user_id, cashier_name, shift_label, time_range,
    opened_at, closed_at, opening_cash, cash_total, qris_total,
    transfer_total, expected_cash, actual_cash, variance, notes, status
  ) values (
    v_uid,
    coalesce(nullif(btrim(v_name), ''), 'Staff Costa Gym'),
    'Shift Harian',
    to_char(p_start_time, 'HH24:MI') || ' - ' || to_char(p_end_time, 'HH24:MI'),
    v_start, v_end, p_opening_cash, v_cash, v_qris,
    v_transfer, v_expected, p_actual_cash, p_actual_cash - v_expected,
    btrim(coalesce(p_notes, '')), 'closed'
  ) returning * into s;

  return s;
end
$function$;

-- #5: Aggregate duplicate pos_item_id quantities in private.create_pos_sale_atomic
create or replace function private.create_pos_sale_atomic(
  p_customer_name text default 'Pelanggan Kasir'::text,
  p_payment_method text default 'Tunai'::text,
  p_qris_proof_url text default null::text,
  p_items jsonb default '[]'::jsonb,
  p_discount integer default 0
)
returns public.transactions
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_actor text;
  v_customer text := coalesce(nullif(btrim(p_customer_name), ''), 'Pelanggan Kasir');
  v_qris_url text;
  v_shift public.shifts%rowtype;
  v_item record;
  v_catalog_id uuid;
  v_qty integer;
  v_catalog_row public.pos_items%rowtype;
  v_inv public.inventory_items%rowtype;
  v_resolved_items jsonb := '[]'::jsonb;
  v_stock_lines jsonb := '[]'::jsonb;
  v_gross integer := 0;
  v_discount integer := 0;
  v_total integer := 0;
  v_tx public.transactions%rowtype;
  v_line jsonb;
begin
  if not (select private.is_active_staff()) then
    raise exception 'Akses ditolak: akun staf tidak aktif atau belum login.';
  end if;
  if p_payment_method not in ('Tunai', 'QRIS', 'Transfer') then
    raise exception 'Metode pembayaran tidak valid.';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Keranjang belanja tidak boleh kosong.';
  end if;

  v_qris_url := case
    when p_payment_method in ('QRIS', 'Transfer') then nullif(btrim(coalesce(p_qris_proof_url, '')), '')
    else null
  end;
  if v_qris_url is not null and not private.is_valid_payment_proofs(v_qris_url) then
    raise exception 'URL bukti pembayaran tidak valid.';
  end if;

  for v_item in
    select
      btrim(coalesce(elem->>'id', '')) as raw_id,
      sum(greatest(1, coalesce((elem->>'qty')::integer, 1)))::integer as total_qty
    from jsonb_array_elements(p_items) as elem
    group by btrim(coalesce(elem->>'id', ''))
  loop
    begin
      v_catalog_id := nullif(v_item.raw_id, '')::uuid;
    exception when others then
      raise exception 'ID item menu kasir tidak valid.';
    end;
    if v_catalog_id is null then
      raise exception 'ID item menu kasir tidak valid.';
    end if;

    v_qty := v_item.total_qty;

    select * into v_catalog_row
    from public.pos_items pi
    where pi.id = v_catalog_id and pi.is_active = true;
    if not found then
      raise exception 'Item menu kasir tidak ditemukan atau sudah dinonaktifkan.';
    end if;

    select * into v_inv
    from public.inventory_items ii
    where ii.pos_item_id = v_catalog_id and ii.is_active = true
    for update;

    if found then
      if v_inv.stock < v_qty then
        raise exception 'Stok % tidak cukup (tersisa % %).', v_catalog_row.name, v_inv.stock, v_inv.unit;
      end if;
      v_stock_lines := v_stock_lines || jsonb_build_array(
        jsonb_build_object('id', v_inv.id, 'qty', v_qty, 'name', v_catalog_row.name)
      );
    end if;

    v_resolved_items := v_resolved_items || jsonb_build_array(
      jsonb_build_object('name', v_catalog_row.name, 'qty', v_qty, 'price', greatest(0, v_catalog_row.price))
    );
    v_gross := v_gross + (greatest(0, v_catalog_row.price) * v_qty);
  end loop;

  v_discount := least(v_gross, greatest(0, coalesce(p_discount, 0)));
  v_total := greatest(0, v_gross - v_discount);
  v_actor := private.lookup_staff_display_name(v_uid);
  v_shift := public.ensure_active_shift(coalesce(nullif(v_actor, ''), 'Staff Costa Gym'));

  insert into public.transactions (
    receipt_no, category, customer_name, member_id, visit_id, shift_id,
    payment_method, qris_proof_url, items, discount_amount, total_amount,
    recorded_by, recorded_by_name
  ) values (
    private.generate_receipt_no(), 'Belanja', v_customer, null, null, v_shift.id,
    p_payment_method, v_qris_url, v_resolved_items, v_discount, v_total,
    v_uid, v_actor
  ) returning * into v_tx;

  for v_line in select * from jsonb_array_elements(v_stock_lines) loop
    update public.inventory_items
    set stock = stock - (v_line->>'qty')::numeric
    where id = (v_line->>'id')::uuid;

    insert into public.inventory_movements (
      item_id, type, qty, note, ref_transaction_id, recorded_by, recorded_by_name
    ) values (
      (v_line->>'id')::uuid, 'sale', (v_line->>'qty')::numeric,
      'Penjualan kasir ' || v_tx.receipt_no, v_tx.id, v_uid, v_actor
    );
  end loop;

  return v_tx;
end
$function$;

-- #3 & #4: staff_soft_delete_recent_item restores POS stock and blocks Membership direct delete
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
  cutoff timestamptz := deleted_time - interval '1 hour';
  reason text := coalesce(nullif(btrim(p_reason), ''), 'Dihapus Staff');
  unrestricted boolean;
  target_visit public.visits;
  target_tx public.transactions;
  target_member_visit public.member_visits;
  v_mov record;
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
    if not unrestricted and target_visit.visited_at <= cutoff then
      raise exception 'Batas hapus langsung 1 jam sudah lewat. Ajukan permintaan hapus ke Owner.';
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
    if target_tx.category = 'Membership' then
      raise exception 'Transaksi Membership tidak dapat dihapus langsung dari kasir. Gunakan Hapus Member (<24 jam) atau Koreksi Masa Aktif di Detail Member.';
    end if;
    if not unrestricted and target_tx.created_at <= cutoff then
      raise exception 'Batas hapus langsung 1 jam sudah lewat. Ajukan permintaan hapus ke Owner.';
    end if;

    update public.transactions
    set deleted_at = deleted_time, deleted_by = actor_id, deleted_by_name = actor_name, delete_reason = reason
    where id = p_target_id;

    if target_tx.visit_id is not null then
      update public.visits
      set deleted_at = deleted_time, deleted_by = actor_id, deleted_by_name = actor_name, delete_reason = 'Terkait penghapusan transaksi'
      where id = target_tx.visit_id and deleted_at is null;
    end if;

    for v_mov in
      select
        m.item_id,
        sum(case when m.type = 'sale' then m.qty when m.type = 'in' then -m.qty else 0 end) as net_sold
      from public.inventory_movements m
      where m.ref_transaction_id = p_target_id
      group by m.item_id
      having sum(case when m.type = 'sale' then m.qty when m.type = 'in' then -m.qty else 0 end) > 0
    loop
      update public.inventory_items
      set stock = stock + v_mov.net_sold
      where id = v_mov.item_id;

      insert into public.inventory_movements (
        item_id, type, qty, note, ref_transaction_id, recorded_by, recorded_by_name
      ) values (
        v_mov.item_id, 'in', v_mov.net_sold,
        'Batal penjualan kasir ' || coalesce(target_tx.receipt_no, ''),
        p_target_id, actor_id, actor_name
      );
    end loop;

  elsif p_target_type = 'member_visit' then
    select * into target_member_visit from public.member_visits where id = p_target_id and deleted_at is null for update;
    if not found then
      raise exception 'Kunjungan member tidak ditemukan atau sudah di tong sampah.';
    end if;
    if not unrestricted and target_member_visit.visited_at <= cutoff then
      raise exception 'Batas hapus langsung 1 jam sudah lewat. Ajukan permintaan hapus ke Owner.';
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

-- #3 & #4: owner_soft_delete_item restores POS stock and blocks Membership direct delete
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
  v_mov record;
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
      raise exception 'Transaksi Membership tidak dapat dihapus langsung dari kasir. Gunakan Hapus Member (<24 jam) atau Koreksi Masa Aktif di Detail Member.';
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

    for v_mov in
      select
        m.item_id,
        sum(case when m.type = 'sale' then m.qty when m.type = 'in' then -m.qty else 0 end) as net_sold
      from public.inventory_movements m
      where m.ref_transaction_id = p_target_id
      group by m.item_id
      having sum(case when m.type = 'sale' then m.qty when m.type = 'in' then -m.qty else 0 end) > 0
    loop
      update public.inventory_items
      set stock = stock + v_mov.net_sold
      where id = v_mov.item_id;

      insert into public.inventory_movements (
        item_id, type, qty, note, ref_transaction_id, recorded_by, recorded_by_name
      ) values (
        v_mov.item_id, 'in', v_mov.net_sold,
        'Batal penjualan kasir ' || coalesce(v_tx.receipt_no, ''),
        p_target_id, v_uid, v_actor
      );
    end loop;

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

-- #3: owner_restore_deleted_item re-deducts stock when restoring a deleted POS transaction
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
  v_uid uuid := (select auth.uid());
  v_actor text;
  v_tx public.transactions%rowtype;
  v_mov record;
begin
  if not (select private.is_owner()) then
    raise exception 'Akses ditolak: hanya Owner yang dapat memulihkan data dari tong sampah.';
  end if;

  v_actor := private.lookup_staff_display_name(v_uid);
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

    for v_mov in
      select distinct on (m.item_id)
        m.item_id,
        m.qty,
        ii.name as item_name,
        ii.unit as item_unit,
        ii.stock as current_stock
      from public.inventory_movements m
      join public.inventory_items ii on ii.id = m.item_id
      where m.ref_transaction_id = p_target_id
        and m.type = 'in'
      order by m.item_id, m.created_at desc
    loop
      if v_mov.current_stock < v_mov.qty then
        raise exception 'Stok % tidak cukup untuk memulihkan transaksi (tersisa % %).', v_mov.item_name, v_mov.current_stock, v_mov.item_unit;
      end if;
      update public.inventory_items
      set stock = stock - v_mov.qty
      where id = v_mov.item_id;

      insert into public.inventory_movements (
        item_id, type, qty, note, ref_transaction_id, recorded_by, recorded_by_name
      ) values (
        v_mov.item_id, 'sale', v_mov.qty,
        'Pulihkan penjualan kasir ' || coalesce(v_tx.receipt_no, ''),
        p_target_id, v_uid, v_actor
      );
    end loop;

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

-- #7: Check start_date (belum_aktif) in record_member_visit_by_token
create or replace function public.record_member_visit_by_token(
  p_token_or_code text,
  p_method text default 'qr'::text,
  p_force boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_raw text := btrim(coalesce(p_token_or_code, ''));
  v_clean text := v_raw;
  v_member public.members%rowtype;
  v_latest public.member_visits%rowtype;
  v_inserted public.member_visits%rowtype;
  v_total_visits integer := 0;
  v_today_wib date := (now() at time zone 'Asia/Jakarta')::date;
  v_start_wib date;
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

  select * into v_member
  from public.members m
  where m.card_token = v_clean
     or lower(m.member_code) = lower(v_clean)
     or m.id::text = v_clean
  limit 1;

  if not found then
    return jsonb_build_object('status', 'not_found', 'member', null, 'visit', null, 'total_visits', 0);
  end if;

  v_start_wib := (v_member.start_date at time zone 'Asia/Jakarta')::date;
  v_days_left := ((v_member.end_date at time zone 'Asia/Jakarta')::date - v_today_wib);
  v_status_label := case
    when v_days_left < 0 then 'expired'
    when v_start_wib > v_today_wib then 'belum_aktif'
    when v_days_left <= 7 then 'hampir_habis'
    else 'aktif'
  end;

  select count(*)::integer into v_total_visits
  from public.member_visits mv
  where mv.member_id = v_member.id and mv.deleted_at is null;

  if v_status_label in ('expired', 'belum_aktif') and not coalesce(p_force, false) then
    return jsonb_build_object(
      'status', v_status_label,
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

  select * into v_latest
  from public.member_visits mv
  where mv.member_id = v_member.id and mv.deleted_at is null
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
$function$;
