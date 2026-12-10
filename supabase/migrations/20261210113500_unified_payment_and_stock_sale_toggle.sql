-- Unified Pembayaran (tickets + products in 1 receipt) & Stok sale toggle/edit

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS note text NOT NULL DEFAULT '';

ALTER TABLE public.inventory_items
  ADD COLUMN IF NOT EXISTS is_for_sale boolean NOT NULL DEFAULT true;

-- Update inventory_create_item to support p_is_for_sale
DROP FUNCTION IF EXISTS public.inventory_create_item(text, text, numeric, numeric, integer, integer, text);

CREATE OR REPLACE FUNCTION public.inventory_create_item(
  p_name text,
  p_unit text DEFAULT 'pcs'::text,
  p_stock numeric DEFAULT 0,
  p_min_stock numeric DEFAULT 0,
  p_cost_price integer DEFAULT 0,
  p_sell_price integer DEFAULT 0,
  p_category text DEFAULT 'Belanja Stok'::text,
  p_is_for_sale boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  v_item public.inventory_items%rowtype;
  v_pos public.pos_items%rowtype;
  v_pos_id uuid := null;
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
  v_unit text := coalesce(nullif(btrim(coalesce(p_unit, '')), ''), 'pcs');
  v_for_sale boolean := coalesce(p_is_for_sale, true);
  v_actor text := private.lookup_staff_display_name(auth.uid());
begin
  if not (select private.is_active_staff()) then raise exception 'Akses ditolak.'; end if;
  if v_name is null then raise exception 'Nama barang wajib diisi.'; end if;
  if coalesce(p_stock, 0) < 0 or coalesce(p_min_stock, 0) < 0 or coalesce(p_cost_price, 0) < 0 or coalesce(p_sell_price, 0) < 0 then
    raise exception 'Nilai stok atau harga tidak valid.';
  end if;

  if v_for_sale then
    insert into public.pos_items (name, category, price, is_active)
    values (v_name, coalesce(nullif(btrim(p_category), ''), 'Belanja Stok'), greatest(0, coalesce(p_sell_price, 0)), true)
    returning * into v_pos;
    v_pos_id := v_pos.id;
  end if;

  insert into public.inventory_items (name, unit, stock, min_stock, cost_price, sell_price, pos_item_id, is_for_sale)
  values (v_name, v_unit, coalesce(p_stock, 0), coalesce(p_min_stock, 0), greatest(0, coalesce(p_cost_price, 0)), greatest(0, coalesce(p_sell_price, 0)), v_pos_id, v_for_sale)
  returning * into v_item;

  if coalesce(p_stock, 0) > 0 then
    insert into public.inventory_movements (item_id, type, qty, unit_cost, note, recorded_by, recorded_by_name)
    values (v_item.id, 'in', p_stock, greatest(0, coalesce(p_cost_price, 0)), 'Stok awal', auth.uid(), v_actor);
  end if;

  return to_jsonb(v_item);
end $function$;

REVOKE ALL ON FUNCTION public.inventory_create_item(text, text, numeric, numeric, integer, integer, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inventory_create_item(text, text, numeric, numeric, integer, integer, text, boolean) TO authenticated, service_role;

-- Update inventory_set_active so pos_items only activates if is_for_sale is true
CREATE OR REPLACE FUNCTION public.inventory_set_active(p_item_id uuid, p_active boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  v_pos uuid;
  v_for_sale boolean;
begin
  if not (select private.is_active_staff()) then raise exception 'Akses ditolak.'; end if;
  update public.inventory_items
  set is_active = coalesce(p_active, false)
  where id = p_item_id
  returning pos_item_id, is_for_sale into v_pos, v_for_sale;

  if v_pos is not null then
    update public.pos_items
    set is_active = (coalesce(p_active, false) and coalesce(v_for_sale, true))
    where id = v_pos;
  end if;
end $function$;

-- Toggle whether an inventory item is sold in Pembayaran
CREATE OR REPLACE FUNCTION public.inventory_set_for_sale(
  p_item_id uuid,
  p_for_sale boolean,
  p_sell_price integer DEFAULT NULL,
  p_category text DEFAULT 'Belanja Stok'::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  v_item public.inventory_items%rowtype;
  v_pos public.pos_items%rowtype;
  v_for_sale boolean := coalesce(p_for_sale, false);
  v_price integer;
begin
  if not (select private.is_active_staff()) then raise exception 'Akses ditolak.'; end if;
  select * into v_item from public.inventory_items where id = p_item_id and deleted_at is null for update;
  if not found then raise exception 'Barang tidak ditemukan.'; end if;

  v_price := greatest(0, coalesce(p_sell_price, v_item.sell_price, 0));

  if v_for_sale then
    if v_item.pos_item_id is null then
      insert into public.pos_items (name, category, price, is_active)
      values (v_item.name, coalesce(nullif(btrim(p_category), ''), 'Belanja Stok'), v_price, v_item.is_active)
      returning * into v_pos;
      update public.inventory_items
      set is_for_sale = true, sell_price = v_price, pos_item_id = v_pos.id
      where id = p_item_id
      returning * into v_item;
    else
      update public.pos_items
      set name = v_item.name, price = v_price, is_active = v_item.is_active
      where id = v_item.pos_item_id;
      update public.inventory_items
      set is_for_sale = true, sell_price = v_price
      where id = p_item_id
      returning * into v_item;
    end if;
  else
    if v_item.pos_item_id is not null then
      update public.pos_items set is_active = false where id = v_item.pos_item_id;
    end if;
    update public.inventory_items
    set is_for_sale = false
    where id = p_item_id
    returning * into v_item;
  end if;

  return to_jsonb(v_item);
end $function$;

REVOKE ALL ON FUNCTION public.inventory_set_for_sale(uuid, boolean, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inventory_set_for_sale(uuid, boolean, integer, text) TO authenticated, service_role;

-- Update inventory item details (and sync linked pos_items)
CREATE OR REPLACE FUNCTION public.inventory_update_item(
  p_item_id uuid,
  p_name text,
  p_unit text DEFAULT 'pcs'::text,
  p_min_stock numeric DEFAULT 0,
  p_sell_price integer DEFAULT 0,
  p_category text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  v_item public.inventory_items%rowtype;
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
  v_unit text := coalesce(nullif(btrim(coalesce(p_unit, '')), ''), 'pcs');
  v_price integer := greatest(0, coalesce(p_sell_price, 0));
  v_min numeric := greatest(0, coalesce(p_min_stock, 0));
begin
  if not (select private.is_active_staff()) then raise exception 'Akses ditolak.'; end if;
  if v_name is null then raise exception 'Nama barang wajib diisi.'; end if;

  update public.inventory_items
  set name = v_name, unit = v_unit, min_stock = v_min, sell_price = v_price
  where id = p_item_id and deleted_at is null
  returning * into v_item;

  if not found then raise exception 'Barang tidak ditemukan.'; end if;

  if v_item.pos_item_id is not null then
    update public.pos_items
    set
      name = v_name,
      price = v_price,
      category = coalesce(nullif(btrim(p_category), ''), category)
    where id = v_item.pos_item_id;
  end if;

  return to_jsonb(v_item);
end $function$;

REVOKE ALL ON FUNCTION public.inventory_update_item(uuid, text, text, numeric, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inventory_update_item(uuid, text, text, numeric, integer, text) TO authenticated, service_role;

-- Unified payment checkout RPC (tickets only, products only, or combined in 1 receipt)
CREATE OR REPLACE FUNCTION private.create_payment_atomic(
  p_customer_name text DEFAULT ''::text,
  p_note text DEFAULT ''::text,
  p_payment_method text DEFAULT 'Tunai'::text,
  p_qris_proof_url text DEFAULT NULL::text,
  p_discount integer DEFAULT 0,
  p_ticket_breakdown jsonb DEFAULT NULL::jsonb,
  p_product_items jsonb DEFAULT NULL::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_actor text;
  v_note text := btrim(coalesce(p_note, ''));
  v_has_tickets boolean := (p_ticket_breakdown is not null and jsonb_typeof(p_ticket_breakdown) = 'array' and jsonb_array_length(p_ticket_breakdown) > 0);
  v_has_products boolean := (p_product_items is not null and jsonb_typeof(p_product_items) = 'array' and jsonb_array_length(p_product_items) > 0);
  v_customer text;
  v_category text;
  v_qris_url text;
  v_config jsonb;
  v_fallback integer := 30000;
  v_raw_tickets jsonb := '[]'::jsonb;
  v_ticket_items jsonb := '[]'::jsonb;
  v_product_resolved jsonb := '[]'::jsonb;
  v_stock_lines jsonb := '[]'::jsonb;
  v_all_items jsonb := '[]'::jsonb;
  v_ticket_qty integer := 0;
  v_ticket_gross integer := 0;
  v_product_gross integer := 0;
  v_unit_price integer := 0;
  v_gross integer := 0;
  v_discount integer := 0;
  v_total integer := 0;
  v_shift public.shifts%rowtype;
  v_visit public.visits%rowtype;
  v_visit_id uuid := null;
  v_tx public.transactions%rowtype;
  v_item record;
  v_catalog_id uuid;
  v_qty integer;
  v_catalog_row public.pos_items%rowtype;
  v_inv public.inventory_items%rowtype;
  v_line jsonb;
begin
  if not (select private.is_active_staff()) then
    raise exception 'Akses ditolak: akun staf tidak aktif atau belum login.';
  end if;
  if p_payment_method not in ('Tunai', 'QRIS', 'Transfer') then
    raise exception 'Metode pembayaran tidak valid.';
  end if;
  if not v_has_tickets and not v_has_products then
    raise exception 'Keranjang pembayaran tidak boleh kosong.';
  end if;

  v_qris_url := case
    when p_payment_method in ('QRIS', 'Transfer') then nullif(btrim(coalesce(p_qris_proof_url, '')), '')
    else null
  end;
  if v_qris_url is not null and not private.is_valid_payment_proofs(v_qris_url) then
    raise exception 'URL bukti pembayaran tidak valid.';
  end if;

  if v_has_tickets then
    select coalesce(s.pricing_config, '{}'::jsonb), coalesce(s.walkin_price, 30000)
    into v_config, v_fallback
    from public.settings s where s.id = 1;

    v_raw_tickets := private.resolve_walkin_items(
      v_config,
      p_ticket_breakdown,
      (now() at time zone 'Asia/Jakarta')::date,
      v_fallback,
      1
    );

    for v_line in select * from jsonb_array_elements(v_raw_tickets) loop
      v_ticket_qty := v_ticket_qty + (v_line->>'qty')::integer;
      v_ticket_gross := v_ticket_gross + ((v_line->>'qty')::integer * (v_line->>'price')::integer);
      v_ticket_items := v_ticket_items || jsonb_build_array(
        v_line || jsonb_build_object('itemType', 'ticket')
      );
    end loop;
  end if;

  if v_has_products then
    for v_item in
      select btrim(coalesce(elem->>'id', '')) as raw_id,
             sum(greatest(1, coalesce((elem->>'qty')::integer, 1)))::integer as total_qty
      from jsonb_array_elements(p_product_items) as elem
      group by btrim(coalesce(elem->>'id', ''))
    loop
      begin
        v_catalog_id := nullif(v_item.raw_id, '')::uuid;
      exception when others then
        raise exception 'ID produk tidak valid.';
      end;
      if v_catalog_id is null then raise exception 'ID produk tidak valid.'; end if;
      v_qty := v_item.total_qty;

      select * into v_catalog_row from public.pos_items pi where pi.id = v_catalog_id and pi.is_active = true;
      if not found then
        raise exception 'Produk tidak ditemukan atau sudah dinonaktifkan.';
      end if;

      select * into v_inv from public.inventory_items ii where ii.pos_item_id = v_catalog_id and ii.is_active = true for update;
      if found then
        if v_inv.stock < v_qty then
          raise exception 'Stok % tidak cukup (tersisa % %).', v_catalog_row.name, v_inv.stock, v_inv.unit;
        end if;
        v_stock_lines := v_stock_lines || jsonb_build_array(
          jsonb_build_object('id', v_inv.id, 'qty', v_qty, 'name', v_catalog_row.name)
        );
      end if;

      v_product_resolved := v_product_resolved || jsonb_build_array(
        jsonb_build_object(
          'name', v_catalog_row.name,
          'qty', v_qty,
          'price', greatest(0, v_catalog_row.price),
          'itemType', 'product'
        )
      );
      v_product_gross := v_product_gross + (greatest(0, v_catalog_row.price) * v_qty);
    end loop;
  end if;

  v_gross := v_ticket_gross + v_product_gross;
  v_discount := least(v_gross, greatest(0, coalesce(p_discount, 0)));
  v_total := greatest(0, v_gross - v_discount);
  v_all_items := v_ticket_items || v_product_resolved;

  v_category := case
    when v_has_tickets and v_has_products then 'Tiket & Belanja'
    when v_has_tickets then 'Tiket Harian'
    else 'Belanja'
  end;

  v_customer := coalesce(
    nullif(btrim(p_customer_name), ''),
    case when v_has_tickets then 'Pengunjung Harian' else 'Pelanggan Kasir' end
  );

  v_actor := private.lookup_staff_display_name(v_uid);
  v_shift := public.ensure_active_shift(coalesce(nullif(v_actor, ''), 'Staff Costa Gym'));

  if v_has_tickets then
    v_unit_price := case when v_ticket_qty > 0 then v_ticket_gross / v_ticket_qty else 0 end;
    insert into public.visits (
      visitor_name, note, qty, unit_price, discount_amount, total_amount,
      payment_method, qris_proof_url, shift_id, recorded_by, recorded_by_name, items
    )
    values (
      v_customer, v_note, v_ticket_qty, v_unit_price,
      case when v_has_products then 0 else v_discount end,
      case when v_has_products then v_ticket_gross else v_total end,
      p_payment_method, v_qris_url, v_shift.id, v_uid, v_actor, v_ticket_items
    )
    returning * into v_visit;
    v_visit_id := v_visit.id;
  end if;

  insert into public.transactions (
    receipt_no, category, customer_name, note, member_id, visit_id, shift_id,
    payment_method, qris_proof_url, items, discount_amount, total_amount,
    recorded_by, recorded_by_name
  )
  values (
    private.generate_receipt_no(), v_category, v_customer, v_note, null, v_visit_id, v_shift.id,
    p_payment_method, v_qris_url, v_all_items, v_discount, v_total,
    v_uid, v_actor
  )
  returning * into v_tx;

  for v_line in select * from jsonb_array_elements(v_stock_lines) loop
    update public.inventory_items
    set stock = stock - (v_line->>'qty')::numeric
    where id = (v_line->>'id')::uuid;

    insert into public.inventory_movements (item_id, type, qty, note, ref_transaction_id, recorded_by, recorded_by_name)
    values (
      (v_line->>'id')::uuid,
      'sale',
      (v_line->>'qty')::numeric,
      'Penjualan ' || v_tx.receipt_no,
      v_tx.id,
      v_uid,
      v_actor
    );
  end loop;

  return jsonb_build_object(
    'transaction', to_jsonb(v_tx),
    'visit', case when v_visit_id is not null then to_jsonb(v_visit) else null end
  );
end $function$;

CREATE OR REPLACE FUNCTION public.create_payment_atomic(
  p_customer_name text DEFAULT ''::text,
  p_note text DEFAULT ''::text,
  p_payment_method text DEFAULT 'Tunai'::text,
  p_qris_proof_url text DEFAULT NULL::text,
  p_discount integer DEFAULT 0,
  p_request_id uuid DEFAULT gen_random_uuid(),
  p_ticket_breakdown jsonb DEFAULT NULL::jsonb,
  p_product_items jsonb DEFAULT NULL::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  args jsonb := jsonb_build_array(
    'payment',
    p_customer_name,
    btrim(coalesce(p_note, '')),
    p_payment_method,
    p_discount,
    p_ticket_breakdown,
    p_product_items
  );
  tx public.transactions;
  result jsonb;
begin
  tx := private.replayed_payment(p_request_id, args);
  if tx.id is not null then
    return jsonb_build_object(
      'transaction', to_jsonb(tx),
      'visit', (select to_jsonb(v) from public.visits v where id = tx.visit_id)
    );
  end if;
  result := private.create_payment_atomic(
    p_customer_name,
    p_note,
    p_payment_method,
    p_qris_proof_url,
    p_discount,
    p_ticket_breakdown,
    p_product_items
  );
  perform private.mark_payment((result#>>'{transaction,id}')::uuid, p_request_id, args);
  return result;
end $function$;

REVOKE ALL ON FUNCTION public.create_payment_atomic(text, text, text, text, integer, uuid, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_payment_atomic(text, text, text, text, integer, uuid, jsonb, jsonb) TO authenticated, service_role;
