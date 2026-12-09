-- Backfill initial period rows into public.membership_periods for migrated members
-- so renewing a migrated member never hides their original migrated history,
-- and ensure private.renew_member_atomic always preserves an initial period row.

INSERT INTO public.membership_periods (
  member_id, action_type, months, start_date, end_date,
  price_per_month, discount_amount, total_amount, payment_method,
  recorded_by, recorded_by_name, notes, created_at
)
SELECT
  m.id,
  'new',
  GREATEST(1, COALESCE(NULLIF((m.membership_history->0->>'months')::integer, 0), 1)),
  COALESCE(NULLIF(m.membership_history->0->>'startDate', '')::timestamptz, m.start_date),
  COALESCE(NULLIF(m.membership_history->0->>'endDate', '')::timestamptz, m.end_date),
  0, 0, 0, 'Tunai',
  m.created_by,
  COALESCE(NULLIF(m.created_by_name, ''), 'Owner Costa Gym'),
  COALESCE(NULLIF(m.membership_history->0->>'note', ''), 'Member lama (migrasi sistem)'),
  m.created_at
FROM public.members m
WHERE NOT EXISTS (
  SELECT 1 FROM public.membership_periods mp
  WHERE mp.member_id = m.id AND mp.action_type = 'new'
);

CREATE OR REPLACE FUNCTION private.renew_member_atomic(
  p_member_id uuid,
  p_start_date timestamp with time zone DEFAULT now(),
  p_end_date timestamp with time zone DEFAULT NULL::timestamp with time zone,
  p_months integer DEFAULT 1,
  p_payment_method text DEFAULT 'Tunai'::text,
  p_qris_proof_url text DEFAULT NULL::text,
  p_notes text DEFAULT ''::text,
  p_discount integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_actor text;
  v_existing public.members%rowtype;
  v_months integer := greatest(1, coalesce(p_months, 1));
  v_start timestamptz := coalesce(p_start_date, now());
  v_end timestamptz;
  v_price integer := 175000;
  v_gross integer := 0;
  v_discount integer := 0;
  v_total integer := 0;
  v_qris_url text;
  v_clean_notes text := coalesce(nullif(btrim(p_notes), ''), 'Perpanjang membership');
  v_shift public.shifts%rowtype;
  v_tx public.transactions%rowtype;
  v_period public.membership_periods%rowtype;
  v_items jsonb;
begin
  if not (select private.is_active_staff()) then
    raise exception 'Akses ditolak: akun staf tidak aktif atau belum login.';
  end if;

  if p_payment_method not in ('Tunai', 'QRIS', 'Transfer') then
    raise exception 'Metode pembayaran tidak valid.';
  end if;

  v_qris_url := case
    when p_payment_method in ('QRIS', 'Transfer') then nullif(btrim(coalesce(p_qris_proof_url, '')), '')
    else null
  end;
  if v_qris_url is not null and not private.is_valid_payment_proofs(v_qris_url) then
    raise exception 'URL bukti pembayaran tidak valid.';
  end if;

  select * into v_existing from public.members m where m.id = p_member_id for update;
  if not found then
    raise exception 'Data member tidak ditemukan.';
  end if;

  if not exists (select 1 from public.membership_periods mp where mp.member_id = v_existing.id) then
    insert into public.membership_periods (
      member_id, action_type, months, start_date, end_date,
      price_per_month, discount_amount, total_amount, payment_method,
      recorded_by, recorded_by_name, notes, created_at
    ) values (
      v_existing.id,
      'new',
      greatest(1, coalesce(nullif((v_existing.membership_history->0->>'months')::integer, 0), 1)),
      coalesce(nullif(v_existing.membership_history->0->>'startDate', '')::timestamptz, v_existing.start_date),
      coalesce(nullif(v_existing.membership_history->0->>'endDate', '')::timestamptz, v_existing.end_date),
      0, 0, 0, 'Tunai',
      v_existing.created_by,
      coalesce(nullif(v_existing.created_by_name, ''), 'Owner Costa Gym'),
      coalesce(nullif(v_existing.membership_history->0->>'note', ''), 'Member lama (migrasi sistem)'),
      v_existing.created_at
    );
  end if;

  v_end := coalesce(
    p_end_date,
    ((v_start at time zone 'Asia/Jakarta')::timestamp + make_interval(months => v_months))
      at time zone 'Asia/Jakarta'
  );
  if v_end < v_start then
    raise exception 'Tanggal berakhir tidak boleh lebih awal dari tanggal mulai.';
  end if;

  v_actor := private.lookup_staff_display_name(v_uid);
  v_shift := public.ensure_active_shift(coalesce(nullif(v_actor, ''), 'Staff Costa Gym'));

  select coalesce(s.member_monthly_price, 175000) into v_price from public.settings s where s.id = 1;
  v_price := greatest(0, coalesce(v_price, 175000));
  v_gross := greatest(0, v_months * v_price);
  v_discount := least(v_gross, greatest(0, coalesce(p_discount, 0)));
  v_total := greatest(0, v_gross - v_discount);

  update public.members
  set
    start_date = v_start,
    end_date = v_end,
    membership_history = coalesce(membership_history, '[]'::jsonb) || jsonb_build_array(
      jsonb_build_object(
        'startDate', v_start,
        'endDate', v_end,
        'months', v_months,
        'note', v_clean_notes,
        'createdAt', now()
      )
    )
  where id = v_existing.id;

  v_items := jsonb_build_array(
    jsonb_build_object(
      'name', format('Perpanjang Membership (%s Bulan)', v_months),
      'qty', v_months,
      'price', v_price
    )
  );

  insert into public.transactions (
    receipt_no, category, customer_name, member_id, visit_id, shift_id,
    payment_method, qris_proof_url, items, discount_amount, total_amount,
    recorded_by, recorded_by_name
  ) values (
    private.generate_receipt_no(), 'Membership', v_existing.name, v_existing.id, null, v_shift.id,
    p_payment_method, v_qris_url, v_items, v_discount, v_total,
    v_uid, v_actor
  ) returning * into v_tx;

  insert into public.membership_periods (
    member_id, action_type, months, start_date, end_date,
    price_per_month, discount_amount, total_amount, payment_method,
    transaction_id, recorded_by, recorded_by_name, notes
  ) values (
    v_existing.id, 'renew', v_months, v_start, v_end,
    v_price, v_discount, v_total, p_payment_method,
    v_tx.id, v_uid, v_actor, v_clean_notes
  ) returning * into v_period;

  return jsonb_build_object('transaction', to_jsonb(v_tx), 'period', to_jsonb(v_period));
end;
$function$;
