-- Remove the 50-person per category limit in private.resolve_walkin_items

CREATE OR REPLACE FUNCTION private.resolve_walkin_items(
  p_config jsonb,
  p_breakdown jsonb,
  p_date date,
  p_fallback_price integer,
  p_fallback_qty integer
)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO ''
AS $function$
declare
  v_categories jsonb := coalesce(p_config->'categories', '[]'::jsonb);
  v_schedule jsonb; v_override jsonb; v_entry jsonb; v_cat jsonb; v_cat_id text; v_qty integer; v_price integer;
  v_items jsonb := '[]'::jsonb; v_dow integer := extract(dow from p_date)::integer; v_sched_id text;
begin
  if jsonb_array_length(v_categories) = 0 or p_breakdown is null or jsonb_typeof(p_breakdown) <> 'array' or jsonb_array_length(p_breakdown) = 0 then
    return jsonb_build_array(jsonb_build_object('categoryId', '', 'name', 'Tiket Harian', 'qty', greatest(1, coalesce(p_fallback_qty, 1)), 'price', greatest(0, coalesce(p_fallback_price, 0))));
  end if;
  select o into v_override from jsonb_array_elements(coalesce(p_config->'overrides', '[]'::jsonb)) o where o->>'date' = to_char(p_date, 'YYYY-MM-DD') limit 1;
  if v_override is not null then v_sched_id := v_override->>'scheduleId'; end if;
  if v_sched_id is not null then
    select s into v_schedule from jsonb_array_elements(coalesce(p_config->'schedules', '[]'::jsonb)) s where s->>'id' = v_sched_id limit 1;
  end if;
  if v_schedule is null then
    select s into v_schedule from jsonb_array_elements(coalesce(p_config->'schedules', '[]'::jsonb)) s
    where exists (select 1 from jsonb_array_elements_text(coalesce(s->'days', '[]'::jsonb)) d where d::integer = v_dow)
    order by coalesce((s->>'priority')::integer, 0) desc limit 1;
  end if;
  for v_entry in select * from jsonb_array_elements(p_breakdown) loop
    v_cat_id := nullif(btrim(coalesce(v_entry->>'categoryId', '')), '');
    v_qty := greatest(0, coalesce((v_entry->>'qty')::integer, 0));
    continue when v_qty = 0;
    select c into v_cat from jsonb_array_elements(v_categories) c where c->>'id' = v_cat_id limit 1;
    if v_cat is null then raise exception 'Kategori pengunjung tidak ditemukan.'; end if;
    v_price := coalesce((v_schedule->'prices'->>v_cat_id)::integer, p_fallback_price);
    v_items := v_items || jsonb_build_array(jsonb_build_object('categoryId', v_cat_id, 'name', v_cat->>'name', 'qty', v_qty, 'price', greatest(0, coalesce(v_price, 0))));
  end loop;
  if jsonb_array_length(v_items) = 0 then raise exception 'Pilih minimal satu kategori pengunjung.'; end if;
  return v_items;
end $function$;
