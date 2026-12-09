-- Add optional note (keterangan) column to public.visits and wire into create_walkin_atomic

ALTER TABLE public.visits
  ADD COLUMN IF NOT EXISTS note text NOT NULL DEFAULT '';

DROP FUNCTION IF EXISTS private.create_walkin_atomic(text, integer, text, text, integer, jsonb);

CREATE OR REPLACE FUNCTION private.create_walkin_atomic(
  p_visitor_name text,
  p_qty integer,
  p_payment_method text,
  p_qris_proof_url text,
  p_discount integer,
  p_breakdown jsonb DEFAULT NULL::jsonb,
  p_note text DEFAULT ''::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_actor text;
  v_name text := coalesce(nullif(btrim(p_visitor_name), ''), 'Pengunjung Harian');
  v_note text := btrim(coalesce(p_note, ''));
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
  if not (select private.is_active_staff()) then raise exception 'Akses ditolak: akun staf tidak aktif atau belum login.'; end if;
  if p_payment_method not in ('Tunai', 'QRIS', 'Transfer') then raise exception 'Metode pembayaran tidak valid.'; end if;
  v_qris_url := case when p_payment_method in ('QRIS', 'Transfer') then nullif(btrim(coalesce(p_qris_proof_url, '')), '') else null end;
  if v_qris_url is not null and not private.is_valid_payment_proofs(v_qris_url) then raise exception 'URL bukti pembayaran tidak valid.'; end if;
  select coalesce(s.pricing_config, '{}'::jsonb), coalesce(s.walkin_price, 30000) into v_config, v_fallback from public.settings s where s.id = 1;
  v_items := private.resolve_walkin_items(v_config, p_breakdown, (now() at time zone 'Asia/Jakarta')::date, v_fallback, p_qty);
  for v_line in select * from jsonb_array_elements(v_items) loop
    v_qty := v_qty + (v_line->>'qty')::integer;
    v_gross := v_gross + ((v_line->>'qty')::integer * (v_line->>'price')::integer);
  end loop;
  v_unit_price := case when v_qty > 0 then v_gross / v_qty else 0 end;
  v_discount := least(v_gross, greatest(0, coalesce(p_discount, 0)));
  v_total := greatest(0, v_gross - v_discount);
  v_actor := private.lookup_staff_display_name(v_uid);
  v_shift := public.ensure_active_shift(coalesce(nullif(v_actor, ''), 'Staff Costa Gym'));
  insert into public.visits (visitor_name, note, qty, unit_price, discount_amount, total_amount, payment_method, qris_proof_url, shift_id, recorded_by, recorded_by_name, items)
  values (v_name, v_note, v_qty, v_unit_price, v_discount, v_total, p_payment_method, v_qris_url, v_shift.id, v_uid, v_actor, v_items)
  returning * into v_visit;
  insert into public.transactions (receipt_no, category, customer_name, member_id, visit_id, shift_id, payment_method, qris_proof_url, items, discount_amount, total_amount, recorded_by, recorded_by_name)
  values (private.generate_receipt_no(), 'Tiket Harian', v_name, null, v_visit.id, v_shift.id, p_payment_method, v_qris_url, v_items, v_discount, v_total, v_uid, v_actor)
  returning * into v_tx;
  return jsonb_build_object('visit', to_jsonb(v_visit), 'transaction', to_jsonb(v_tx));
end $function$;

DROP FUNCTION IF EXISTS public.create_walkin_atomic(text, integer, text, text, integer, uuid, jsonb);

CREATE OR REPLACE FUNCTION public.create_walkin_atomic(
  p_visitor_name text,
  p_qty integer DEFAULT 1,
  p_payment_method text DEFAULT 'Tunai'::text,
  p_qris_proof_url text DEFAULT NULL::text,
  p_discount integer DEFAULT 0,
  p_request_id uuid DEFAULT gen_random_uuid(),
  p_breakdown jsonb DEFAULT NULL::jsonb,
  p_note text DEFAULT ''::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  args jsonb := jsonb_build_array('walkin', p_visitor_name, p_qty, p_payment_method, p_discount, p_breakdown, btrim(coalesce(p_note, '')));
  tx public.transactions;
  result jsonb;
begin
  tx := private.replayed_payment(p_request_id, args);
  if tx.id is not null then
    return jsonb_build_object('transaction', to_jsonb(tx), 'visit', (select to_jsonb(v) from public.visits v where id = tx.visit_id));
  end if;
  result := private.create_walkin_atomic(p_visitor_name, p_qty, p_payment_method, p_qris_proof_url, p_discount, p_breakdown, p_note);
  perform private.mark_payment((result#>>'{transaction,id}')::uuid, p_request_id, args);
  return result;
end $function$;

REVOKE ALL ON FUNCTION public.create_walkin_atomic(text, integer, text, text, integer, uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_walkin_atomic(text, integer, text, text, integer, uuid, jsonb, text) TO authenticated, service_role;
