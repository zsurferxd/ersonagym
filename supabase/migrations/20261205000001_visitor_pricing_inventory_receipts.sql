-- Visitor categories + weekday price schedules, inventory, and expense receipts.

-- ---------------------------------------------------------------------------
-- 1. Visitor pricing config (categories, weekday schedules, per-date overrides)
-- ---------------------------------------------------------------------------
alter table public.settings
  add column if not exists pricing_config jsonb not null default jsonb_build_object(
    'categories', jsonb_build_array(
      jsonb_build_object('id', 'anak', 'name', 'Anak-anak'),
      jsonb_build_object('id', 'dewasa', 'name', 'Dewasa')
    ),
    'schedules', jsonb_build_array(
      jsonb_build_object(
        'id', 'reguler', 'name', 'Senin - Sabtu', 'days', jsonb_build_array(1, 2, 3, 4, 5, 6),
        'prices', jsonb_build_object('anak', 25000, 'dewasa', 30000)
      ),
      jsonb_build_object(
        'id', 'minggu', 'name', 'Minggu', 'days', jsonb_build_array(0),
        'prices', jsonb_build_object('anak', 30000, 'dewasa', 40000)
      )
    ),
    'overrides', '[]'::jsonb
  );

alter table public.visits add column if not exists items jsonb not null default '[]'::jsonb;

-- Resolve the ticket lines for a date from pricing_config. Empty config falls
-- back to the legacy single walk-in price.
create or replace function private.resolve_walkin_items(
  p_config jsonb,
  p_breakdown jsonb,
  p_date date,
  p_fallback_price integer,
  p_fallback_qty integer
) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  v_categories jsonb := coalesce(p_config->'categories', '[]'::jsonb);
  v_schedule jsonb;
  v_override jsonb;
  v_entry jsonb;
  v_cat jsonb;
  v_cat_id text;
  v_qty integer;
  v_price integer;
  v_items jsonb := '[]'::jsonb;
  v_dow integer := extract(dow from p_date)::integer;
  v_sched_id text;
begin
  if jsonb_array_length(v_categories) = 0 or p_breakdown is null
     or jsonb_typeof(p_breakdown) <> 'array' or jsonb_array_length(p_breakdown) = 0 then
    return jsonb_build_array(jsonb_build_object(
      'categoryId', '', 'name', 'Tiket Harian',
      'qty', greatest(1, coalesce(p_fallback_qty, 1)),
      'price', greatest(0, coalesce(p_fallback_price, 0))
    ));
  end if;

  select o into v_override
  from jsonb_array_elements(coalesce(p_config->'overrides', '[]'::jsonb)) o
  where o->>'date' = to_char(p_date, 'YYYY-MM-DD')
  limit 1;
  if v_override is not null then
    v_sched_id := v_override->>'scheduleId';
  end if;

  if v_sched_id is not null then
    select s into v_schedule
    from jsonb_array_elements(coalesce(p_config->'schedules', '[]'::jsonb)) s
    where s->>'id' = v_sched_id
    limit 1;
  end if;

  if v_schedule is null then
    select s into v_schedule
    from jsonb_array_elements(coalesce(p_config->'schedules', '[]'::jsonb)) s
    where exists (
      select 1 from jsonb_array_elements_text(coalesce(s->'days', '[]'::jsonb)) d
      where d::integer = v_dow
    )
    order by coalesce((s->>'priority')::integer, 0) desc
    limit 1;
  end if;

  for v_entry in select * from jsonb_array_elements(p_breakdown) loop
    v_cat_id := nullif(btrim(coalesce(v_entry->>'categoryId', '')), '');
    v_qty := greatest(0, least(50, coalesce((v_entry->>'qty')::integer, 0)));
    continue when v_qty = 0;

    select c into v_cat
    from jsonb_array_elements(v_categories) c
    where c->>'id' = v_cat_id
    limit 1;
    if v_cat is null then
      raise exception 'Kategori pengunjung tidak ditemukan.';
    end if;

    v_price := coalesce((v_schedule->'prices'->>v_cat_id)::integer, p_fallback_price);
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'categoryId', v_cat_id,
      'name', v_cat->>'name',
      'qty', v_qty,
      'price', greatest(0, coalesce(v_price, 0))
    ));
  end loop;

  if jsonb_array_length(v_items) = 0 then
    raise exception 'Pilih minimal satu kategori pengunjung.';
  end if;
  return v_items;
end $$;

drop function if exists public.create_walkin_atomic(text, integer, text, text, integer, uuid);
drop function if exists private.create_walkin_atomic(text, integer, text, text, integer);

create or replace function private.create_walkin_atomic(
  p_visitor_name text,
  p_qty integer,
  p_payment_method text,
  p_qris_proof_url text,
  p_discount integer,
  p_breakdown jsonb default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_actor text;
  v_name text := coalesce(nullif(btrim(p_visitor_name), ''), 'Pengunjung Harian');
  v_config jsonb;
  v_fallback integer := 30000;
  v_items jsonb;
  v_qty integer := 0;
  v_gross integer := 0;
  v_unit_price integer := 0;
  v_discount integer := 0;
  v_total integer := 0;
  v_qris_url text;
  v_shift public.shifts%rowtype;
  v_visit public.visits%rowtype;
  v_tx public.transactions%rowtype;
  v_line jsonb;
begin
  if not (select private.is_active_staff()) then
    raise exception 'Akses ditolak: akun staf tidak aktif atau belum login.';
  end if;

  if p_payment_method not in ('Tunai', 'QRIS', 'Transfer') then
    raise exception 'Metode pembayaran tidak valid.';
  end if;

  v_qris_url := case
    when p_payment_method = 'QRIS' then nullif(btrim(coalesce(p_qris_proof_url, '')), '')
    else null
  end;
  if v_qris_url is not null and v_qris_url !~* '^https://' then
    raise exception 'URL bukti QRIS tidak valid.';
  end if;

  select coalesce(s.pricing_config, '{}'::jsonb), coalesce(s.walkin_price, 30000)
    into v_config, v_fallback
  from public.settings s where s.id = 1;

  v_items := private.resolve_walkin_items(
    v_config, p_breakdown, (now() at time zone 'Asia/Jakarta')::date,
    v_fallback, p_qty
  );

  for v_line in select * from jsonb_array_elements(v_items) loop
    v_qty := v_qty + (v_line->>'qty')::integer;
    v_gross := v_gross + ((v_line->>'qty')::integer * (v_line->>'price')::integer);
  end loop;

  v_unit_price := case when v_qty > 0 then v_gross / v_qty else 0 end;
  v_discount := least(v_gross, greatest(0, coalesce(p_discount, 0)));
  v_total := greatest(0, v_gross - v_discount);

  v_actor := private.lookup_staff_display_name(v_uid);
  v_shift := public.ensure_active_shift(coalesce(nullif(v_actor, ''), 'Staff Costa Gym'));

  insert into public.visits (
    visitor_name, qty, unit_price, discount_amount, total_amount,
    payment_method, qris_proof_url, shift_id, recorded_by, recorded_by_name, items
  )
  values (
    v_name, v_qty, v_unit_price, v_discount, v_total,
    p_payment_method, v_qris_url, v_shift.id, v_uid, v_actor, v_items
  )
  returning * into v_visit;

  insert into public.transactions (
    receipt_no, category, customer_name, member_id, visit_id, shift_id,
    payment_method, qris_proof_url, items, discount_amount, total_amount,
    recorded_by, recorded_by_name
  )
  values (
    private.generate_receipt_no(), 'Tiket Harian', v_name, null, v_visit.id, v_shift.id,
    p_payment_method, v_qris_url, v_items, v_discount, v_total, v_uid, v_actor
  )
  returning * into v_tx;

  return jsonb_build_object('visit', to_jsonb(v_visit), 'transaction', to_jsonb(v_tx));
end $$;

create or replace function public.create_walkin_atomic(
  p_visitor_name text,
  p_qty integer default 1,
  p_payment_method text default 'Tunai',
  p_qris_proof_url text default null,
  p_discount integer default 0,
  p_request_id uuid default gen_random_uuid(),
  p_breakdown jsonb default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  args jsonb := jsonb_build_array('walkin', p_visitor_name, p_qty, p_payment_method, p_discount, p_breakdown);
  tx public.transactions;
  result jsonb;
begin
  tx := private.replayed_payment(p_request_id, args);
  if tx.id is not null then
    return jsonb_build_object('transaction', to_jsonb(tx),
      'visit', (select to_jsonb(v) from public.visits v where id = tx.visit_id));
  end if;
  result := private.create_walkin_atomic(
    p_visitor_name, p_qty, p_payment_method, p_qris_proof_url, p_discount, p_breakdown
  );
  perform private.mark_payment((result#>>'{transaction,id}')::uuid, p_request_id, args);
  return result;
end $$;

revoke all on function public.create_walkin_atomic(text, integer, text, text, integer, uuid, jsonb) from public, anon;
grant execute on function public.create_walkin_atomic(text, integer, text, text, integer, uuid, jsonb) to authenticated;
revoke all on function private.resolve_walkin_items(jsonb, jsonb, date, integer, integer) from public, anon, authenticated;
revoke all on function private.create_walkin_atomic(text, integer, text, text, integer, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Expense receipt uploads
-- ---------------------------------------------------------------------------
alter table public.ledger_entries add column if not exists receipt_url text;
grant insert (receipt_url) on public.ledger_entries to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Inventory
-- ---------------------------------------------------------------------------
create table if not exists public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  unit text not null default 'pcs',
  stock numeric(12, 2) not null default 0 check (stock >= 0),
  min_stock numeric(12, 2) not null default 0 check (min_stock >= 0),
  cost_price integer not null default 0 check (cost_price >= 0),
  sell_price integer not null default 0 check (sell_price >= 0),
  pos_item_id uuid references public.pos_items (id) on delete set null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create unique index if not exists inventory_items_pos_item_key
  on public.inventory_items (pos_item_id) where pos_item_id is not null;

create table if not exists public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.inventory_items (id) on delete cascade,
  type text not null check (type in ('in', 'out', 'sale', 'adjustment')),
  qty numeric(12, 2) not null,
  unit_cost integer not null default 0 check (unit_cost >= 0),
  note text not null default '',
  ref_transaction_id uuid references public.transactions (id) on delete set null,
  recorded_by uuid references auth.users (id) on delete set null,
  recorded_by_name text not null default '',
  created_at timestamptz not null default now(),
  check (
    (type in ('in', 'out', 'sale') and qty > 0)
    or (type = 'adjustment' and qty <> 0)
  )
);

create index if not exists inventory_movements_item_created_idx
  on public.inventory_movements (item_id, created_at desc);

alter table public.inventory_items enable row level security;
alter table public.inventory_movements enable row level security;

drop policy if exists inventory_items_select_staff on public.inventory_items;
create policy inventory_items_select_staff on public.inventory_items
  for select to authenticated using ((select private.is_active_staff()));

drop policy if exists inventory_movements_select_staff on public.inventory_movements;
create policy inventory_movements_select_staff on public.inventory_movements
  for select to authenticated using ((select private.is_active_staff()));

grant select on public.inventory_items, public.inventory_movements to authenticated;
grant all on public.inventory_items, public.inventory_movements to service_role;
revoke insert, update, delete, truncate, references, trigger
  on public.inventory_items, public.inventory_movements from public, anon, authenticated;

create or replace function public.inventory_create_item(
  p_name text,
  p_unit text default 'pcs',
  p_stock numeric default 0,
  p_min_stock numeric default 0,
  p_cost_price integer default 0,
  p_sell_price integer default 0,
  p_category text default 'Belanja Stok'
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_item public.inventory_items%rowtype;
  v_pos public.pos_items%rowtype;
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
  v_unit text := coalesce(nullif(btrim(coalesce(p_unit, '')), ''), 'pcs');
  v_actor text := private.lookup_staff_display_name(auth.uid());
begin
  if not (select private.is_active_staff()) then raise exception 'Akses ditolak.'; end if;
  if v_name is null then raise exception 'Nama barang wajib diisi.'; end if;
  if coalesce(p_stock, 0) < 0 or coalesce(p_min_stock, 0) < 0
     or coalesce(p_cost_price, 0) < 0 or coalesce(p_sell_price, 0) < 0 then
    raise exception 'Nilai stok atau harga tidak valid.';
  end if;

  insert into public.pos_items (name, category, price, is_active)
  values (v_name, coalesce(nullif(btrim(p_category), ''), 'Belanja Stok'),
          greatest(0, coalesce(p_sell_price, 0)), true)
  returning * into v_pos;

  insert into public.inventory_items (name, unit, stock, min_stock, cost_price, sell_price, pos_item_id)
  values (v_name, v_unit, coalesce(p_stock, 0), coalesce(p_min_stock, 0),
          greatest(0, coalesce(p_cost_price, 0)), greatest(0, coalesce(p_sell_price, 0)), v_pos.id)
  returning * into v_item;

  if coalesce(p_stock, 0) > 0 then
    insert into public.inventory_movements (item_id, type, qty, unit_cost, note, recorded_by, recorded_by_name)
    values (v_item.id, 'in', p_stock, greatest(0, coalesce(p_cost_price, 0)),
            'Stok awal', auth.uid(), v_actor);
  end if;

  return to_jsonb(v_item);
end $$;

create or replace function public.inventory_record_movement(
  p_item_id uuid,
  p_type text,
  p_qty numeric,
  p_unit_cost integer default 0,
  p_note text default ''
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_item public.inventory_items%rowtype;
  v_delta numeric;
  v_actor text := private.lookup_staff_display_name(auth.uid());
begin
  if not (select private.is_active_staff()) then raise exception 'Akses ditolak.'; end if;
  select * into strict v_item from public.inventory_items where id = p_item_id for update;

  if p_type = 'in' then
    if coalesce(p_qty, 0) <= 0 then raise exception 'Jumlah masuk harus lebih dari 0.'; end if;
    v_delta := p_qty;
    update public.inventory_items
      set stock = stock + v_delta,
          cost_price = case when coalesce(p_unit_cost, 0) > 0 then p_unit_cost else cost_price end
      where id = v_item.id returning * into v_item;
  elsif p_type = 'out' then
    if coalesce(p_qty, 0) <= 0 then raise exception 'Jumlah keluar harus lebih dari 0.'; end if;
    if v_item.stock < p_qty then
      raise exception 'Stok % tidak cukup (tersisa % %).', v_item.name, v_item.stock, v_item.unit;
    end if;
    v_delta := p_qty;
    update public.inventory_items set stock = stock - v_delta
      where id = v_item.id returning * into v_item;
  elsif p_type = 'opname' then
    if coalesce(p_qty, 0) < 0 then raise exception 'Stok fisik tidak valid.'; end if;
    v_delta := p_qty - v_item.stock;
    if v_delta = 0 then raise exception 'Stok fisik sama dengan stok sistem.'; end if;
    update public.inventory_items set stock = p_qty
      where id = v_item.id returning * into v_item;
  else
    raise exception 'Jenis mutasi stok tidak valid.';
  end if;

  insert into public.inventory_movements (item_id, type, qty, unit_cost, note, recorded_by, recorded_by_name)
  values (
    v_item.id,
    case when p_type = 'opname' then 'adjustment' else p_type end,
    v_delta,
    greatest(0, coalesce(p_unit_cost, 0)),
    btrim(coalesce(p_note, '')),
    auth.uid(),
    v_actor
  );

  return to_jsonb(v_item);
end $$;

create or replace function public.inventory_set_active(p_item_id uuid, p_active boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_pos uuid;
begin
  if not (select private.is_active_staff()) then raise exception 'Akses ditolak.'; end if;
  update public.inventory_items set is_active = coalesce(p_active, false)
    where id = p_item_id returning pos_item_id into v_pos;
  if v_pos is not null then
    update public.pos_items set is_active = coalesce(p_active, false) where id = v_pos;
  end if;
end $$;

revoke all on function public.inventory_create_item(text, text, numeric, numeric, integer, integer, text) from public, anon;
revoke all on function public.inventory_record_movement(uuid, text, numeric, integer, text) from public, anon;
revoke all on function public.inventory_set_active(uuid, boolean) from public, anon;
grant execute on function public.inventory_create_item(text, text, numeric, numeric, integer, integer, text) to authenticated;
grant execute on function public.inventory_record_movement(uuid, text, numeric, integer, text) to authenticated;
grant execute on function public.inventory_set_active(uuid, boolean) to authenticated;

-- POS sale decrements linked inventory inside the same transaction.
create or replace function private.create_pos_sale_atomic(
  p_customer_name text default 'Pelanggan Kasir',
  p_payment_method text default 'Tunai',
  p_qris_proof_url text default null,
  p_items jsonb default '[]'::jsonb,
  p_discount integer default 0
) returns public.transactions
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_actor text;
  v_customer text := coalesce(nullif(btrim(p_customer_name), ''), 'Pelanggan Kasir');
  v_qris_url text;
  v_shift public.shifts%rowtype;
  v_item jsonb;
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
    when p_payment_method = 'QRIS' then nullif(btrim(coalesce(p_qris_proof_url, '')), '')
    else null
  end;
  if v_qris_url is not null and v_qris_url !~* '^https://' then
    raise exception 'URL bukti QRIS tidak valid.';
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    begin
      v_catalog_id := nullif(btrim(coalesce(v_item->>'id', '')), '')::uuid;
    exception when others then
      raise exception 'ID item menu kasir tidak valid.';
    end;

    v_qty := greatest(1, coalesce((v_item->>'qty')::integer, 1));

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
  )
  values (
    private.generate_receipt_no(), 'Belanja', v_customer, null, null, v_shift.id,
    p_payment_method, v_qris_url, v_resolved_items, v_discount, v_total, v_uid, v_actor
  )
  returning * into v_tx;

  for v_line in select * from jsonb_array_elements(v_stock_lines) loop
    update public.inventory_items
      set stock = stock - (v_line->>'qty')::numeric
      where id = (v_line->>'id')::uuid;
    insert into public.inventory_movements (item_id, type, qty, note, ref_transaction_id, recorded_by, recorded_by_name)
    values ((v_line->>'id')::uuid, 'sale', (v_line->>'qty')::numeric,
            'Penjualan kasir ' || v_tx.receipt_no, v_tx.id, v_uid, v_actor);
  end loop;

  return v_tx;
end $$;

revoke all on function private.create_pos_sale_atomic(text, text, text, jsonb, integer) from public, anon, authenticated;

-- Realtime refresh for inventory tables.
do $$
begin
  alter publication supabase_realtime add table public.inventory_items;
exception when duplicate_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.inventory_movements;
exception when duplicate_object then null;
end $$;
