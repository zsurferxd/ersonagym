-- Fix fallback p_end_date month arithmetic to evaluate in Asia/Jakarta local calendar time
create or replace function public.create_member_atomic(
  p_name text,
  p_phone text,
  p_notes text default '',
  p_photo_url text default null,
  p_start_date timestamptz default now(),
  p_end_date timestamptz default null,
  p_months integer default 1,
  p_payment_method text default 'Tunai',
  p_qris_proof_url text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_actor text;
  v_clean_name text := btrim(coalesce(p_name, ''));
  v_clean_phone text := btrim(coalesce(p_phone, ''));
  v_clean_notes text := btrim(coalesce(p_notes, ''));
  v_months integer := greatest(1, coalesce(p_months, 1));
  v_start timestamptz := coalesce(p_start_date, now());
  v_end timestamptz;
  v_price integer := 175000;
  v_total integer := 0;
  v_qris_url text;
  v_photo_url text := nullif(btrim(coalesce(p_photo_url, '')), '');
  v_shift public.shifts%rowtype;
  v_member public.members%rowtype;
  v_tx public.transactions%rowtype;
  v_period public.membership_periods%rowtype;
  v_items jsonb;
begin
  if not (select private.is_active_staff()) then
    raise exception 'Akses ditolak: akun staf tidak aktif atau belum login.';
  end if;

  if v_clean_name = '' or v_clean_phone = '' then
    raise exception 'Nama lengkap dan nomor HP member wajib diisi.';
  end if;

  if p_payment_method not in ('Tunai', 'QRIS', 'Transfer') then
    raise exception 'Metode pembayaran tidak valid.';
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

  select coalesce(s.member_monthly_price, 175000)
  into v_price
  from public.settings s
  where s.id = 1;

  v_price := greatest(0, coalesce(v_price, 175000));
  v_total := greatest(0, v_months * v_price);
  v_qris_url := case
    when p_payment_method = 'QRIS' then nullif(btrim(coalesce(p_qris_proof_url, '')), '')
    else null
  end;

  insert into public.members (
    member_code,
    card_token,
    name,
    phone,
    notes,
    photo_url,
    start_date,
    end_date,
    membership_history,
    created_by,
    created_by_name
  )
  values (
    '',
    '',
    v_clean_name,
    v_clean_phone,
    v_clean_notes,
    v_photo_url,
    v_start,
    v_end,
    jsonb_build_array(
      jsonb_build_object(
        'startDate', v_start,
        'endDate', v_end,
        'months', v_months,
        'note', 'Member baru'
      )
    ),
    v_uid,
    v_actor
  )
  returning * into v_member;

  v_items := jsonb_build_array(
    jsonb_build_object(
      'name', 'Membership Baru (' || v_months || ' Bulan)',
      'qty', v_months,
      'price', v_price
    )
  );

  insert into public.transactions (
    receipt_no,
    category,
    customer_name,
    member_id,
    visit_id,
    shift_id,
    payment_method,
    qris_proof_url,
    items,
    total_amount,
    recorded_by,
    recorded_by_name
  )
  values (
    private.generate_receipt_no(),
    'Membership',
    v_member.name,
    v_member.id,
    null,
    v_shift.id,
    p_payment_method,
    v_qris_url,
    v_items,
    v_total,
    v_uid,
    v_actor
  )
  returning * into v_tx;

  insert into public.membership_periods (
    member_id,
    action_type,
    months,
    start_date,
    end_date,
    price_per_month,
    total_amount,
    payment_method,
    transaction_id,
    recorded_by,
    recorded_by_name,
    notes
  )
  values (
    v_member.id,
    'new',
    v_months,
    v_start,
    v_end,
    v_price,
    v_total,
    p_payment_method,
    v_tx.id,
    v_uid,
    v_actor,
    'Pendaftaran member baru'
  )
  returning * into v_period;

  return jsonb_build_object(
    'member', to_jsonb(v_member),
    'transaction', to_jsonb(v_tx),
    'period', to_jsonb(v_period)
  );
end;
$$;

create or replace function public.renew_member_atomic(
  p_member_id uuid,
  p_start_date timestamptz default now(),
  p_end_date timestamptz default null,
  p_months integer default 1,
  p_payment_method text default 'Tunai',
  p_qris_proof_url text default null,
  p_notes text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_actor text;
  v_existing public.members%rowtype;
  v_months integer := greatest(1, coalesce(p_months, 1));
  v_start timestamptz := coalesce(p_start_date, now());
  v_end timestamptz;
  v_price integer := 175000;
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

  select *
  into v_existing
  from public.members m
  where m.id = p_member_id
  for update;

  if not found then
    raise exception 'Data member tidak ditemukan.';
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

  select coalesce(s.member_monthly_price, 175000)
  into v_price
  from public.settings s
  where s.id = 1;

  v_price := greatest(0, coalesce(v_price, 175000));
  v_total := greatest(0, v_months * v_price);
  v_qris_url := case
    when p_payment_method = 'QRIS' then nullif(btrim(coalesce(p_qris_proof_url, '')), '')
    else null
  end;

  update public.members
  set
    start_date = v_start,
    end_date = v_end,
    membership_history = coalesce(v_existing.membership_history, '[]'::jsonb) || jsonb_build_array(
      jsonb_build_object(
        'startDate', v_start,
        'endDate', v_end,
        'months', v_months,
        'note', 'Perpanjang'
      )
    )
  where id = p_member_id;

  v_items := jsonb_build_array(
    jsonb_build_object(
      'name', 'Perpanjang Membership (' || v_months || ' Bulan)',
      'qty', v_months,
      'price', v_price
    )
  );

  insert into public.transactions (
    receipt_no,
    category,
    customer_name,
    member_id,
    visit_id,
    shift_id,
    payment_method,
    qris_proof_url,
    items,
    total_amount,
    recorded_by,
    recorded_by_name
  )
  values (
    private.generate_receipt_no(),
    'Membership',
    v_existing.name,
    v_existing.id,
    null,
    v_shift.id,
    p_payment_method,
    v_qris_url,
    v_items,
    v_total,
    v_uid,
    v_actor
  )
  returning * into v_tx;

  insert into public.membership_periods (
    member_id,
    action_type,
    months,
    start_date,
    end_date,
    price_per_month,
    total_amount,
    payment_method,
    transaction_id,
    recorded_by,
    recorded_by_name,
    notes
  )
  values (
    v_existing.id,
    'renew',
    v_months,
    v_start,
    v_end,
    v_price,
    v_total,
    p_payment_method,
    v_tx.id,
    v_uid,
    v_actor,
    v_clean_notes
  )
  returning * into v_period;

  return jsonb_build_object(
    'transaction', to_jsonb(v_tx),
    'period', to_jsonb(v_period)
  );
end;
$$;
