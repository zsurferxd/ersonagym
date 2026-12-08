CREATE TABLE IF NOT EXISTS public.scanner_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  key_prefix text NOT NULL,
  key_hash text NOT NULL UNIQUE,
  is_active boolean NOT NULL DEFAULT true,
  last_seen_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_scanner_devices_created_by
  ON public.scanner_devices (created_by);

ALTER TABLE public.scanner_devices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "scanner_devices_owner_all" ON public.scanner_devices;
CREATE POLICY "scanner_devices_owner_all"
  ON public.scanner_devices
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND p.role = 'owner'
        AND p.is_active = true
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND p.role = 'owner'
        AND p.is_active = true
    )
  );

CREATE OR REPLACE FUNCTION public.record_member_visit_by_device(
  p_token_or_code text,
  p_device_name text,
  p_method text DEFAULT 'qr',
  p_force boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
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
  v_actor_name text := coalesce(nullif(btrim(p_device_name), ''), 'Scanner Perangkat');
begin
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

  insert into public.member_visits (member_id, method, recorded_by, recorded_by_name)
  values (v_member.id, v_method, null, v_actor_name)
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

REVOKE ALL ON FUNCTION public.record_member_visit_by_device(text, text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_member_visit_by_device(text, text, text, boolean) TO service_role;
