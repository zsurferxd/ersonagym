-- Add discount_amount support to visits, transactions, membership_periods, and atomic RPCs
alter table public.visits
  add column if not exists discount_amount integer not null default 0 check (discount_amount >= 0);

alter table public.transactions
  add column if not exists discount_amount integer not null default 0 check (discount_amount >= 0);

alter table public.membership_periods
  add column if not exists discount_amount integer not null default 0 check (discount_amount >= 0);

create or replace function public.create_walkin_atomic(
  p_visitor_name text,
  p_qty integer default 1,
  p_payment_method text default 'Tunai',
  p_qris_proof_url text default null,
  p_discount integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_actor text;
  v_qty integer := greatest(1, coalesce(p_qty, 1));
  v_name text := coalesce(nullif(btrim(p_visitor_name), ''), 'Pengunjung Harian');
  v_unit_price integer := 30000;
  v_gross integer := 0;
  v_discount integer := 0;
  v_total integer := 0;
  v_qris_url text;
  v_shift public.shifts%rowtype;
  v_visit public.visits%rowtype;
  v_tx public.transactions%rowtype;
  v_items jsonb;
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

  v_actor := private.lookup_staff_display_name(v_uid);
  v_shift := public.ensure_active_shift(coalesce(nullif(v_actor, ''), 'Staff Costa Gym'));

  select coalesce(s.walkin_price, 30000)
  into v_unit_price
  from public.settings s
  where s.id = 1;

  v_unit_price := greatest(0, coalesce(v_unit_price, 30000));
  v_gross := greatest(0, v_qty * v_unit_price);
  v_discount := least(v_gross, greatest(0, coalesce(p_discount, 0)));
  v_total := greatest(0, v_gross - v_discount);

  insert into public.visits (
    visitor_name,
    qty,
    unit_price,
    discount_amount,
    total_amount,
    payment_method,
    qris_proof_url,
    shift_id,
    recorded_by,
    recorded_by_name
  )
  values (
    v_name,
    v_qty,
    v_unit_price,
    v_discount,
    v_total,
    p_payment_method,
    v_qris_url,
    v_shift.id,
    v_uid,
    v_actor
  )
  returning * into v_visit;

  v_items := jsonb_build_array(
    jsonb_build_object(
      'name', 'Tiket Harian Gym',
      'qty', v_qty,
      'price', v_unit_price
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
    discount_amount,
    total_amount,
    recorded_by,
    recorded_by_name
  )
  values (
    private.generate_receipt_no(),
    'Tiket Harian',
    v_name,
    null,
    v_visit.id,
    v_shift.id,
    p_payment_method,
    v_qris_url,
    v_items,
    v_discount,
    v_total,
    v_uid,
    v_actor
  )
  returning * into v_tx;

  return jsonb_build_object(
    'visit', to_jsonb(v_visit),
    'transaction', to_jsonb(v_tx)
  );
end;
$$;

create or replace function public.create_member_atomic(
  p_name text,
  p_phone text,
  p_notes text default '',
  p_photo_url text default null,
  p_start_date timestamptz default now(),
  p_end_date timestamptz default null,
  p_months integer default 1,
  p_payment_method text default 'Tunai',
  p_qris_proof_url text default null,
  p_discount integer default 0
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
  v_gross integer := 0;
  v_discount integer := 0;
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

  if v_photo_url is not null and v_photo_url !~* '^https://' then
    raise exception 'URL foto member tidak valid.';
  end if;

  v_qris_url := case
    when p_payment_method = 'QRIS' then nullif(btrim(coalesce(p_qris_proof_url, '')), '')
    else null
  end;
  if v_qris_url is not null and v_qris_url !~* '^https://' then
    raise exception 'URL bukti QRIS tidak valid.';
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
  v_gross := greatest(0, v_months * v_price);
  v_discount := least(v_gross, greatest(0, coalesce(p_discount, 0)));
  v_total := greatest(0, v_gross - v_discount);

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
      'name', format('Membership Baru (%s Bulan)', v_months),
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
    discount_amount,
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
    v_discount,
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
    discount_amount,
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
    v_discount,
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
  p_notes text default '',
  p_discount integer default 0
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
    when p_payment_method = 'QRIS' then nullif(btrim(coalesce(p_qris_proof_url, '')), '')
    else null
  end;
  if v_qris_url is not null and v_qris_url !~* '^https://' then
    raise exception 'URL bukti QRIS tidak valid.';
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
        'note', v_clean_notes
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
    receipt_no,
    category,
    customer_name,
    member_id,
    visit_id,
    shift_id,
    payment_method,
    qris_proof_url,
    items,
    discount_amount,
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
    v_discount,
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
    discount_amount,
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
    v_discount,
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

create or replace function public.create_pos_sale_atomic(
  p_customer_name text default 'Pelanggan Kasir',
  p_payment_method text default 'Tunai',
  p_qris_proof_url text default null,
  p_items jsonb default '[]'::jsonb,
  p_discount integer default 0
)
returns public.transactions
language plpgsql
security definer
set search_path = ''
as $$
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
  v_resolved_items jsonb := '[]'::jsonb;
  v_gross integer := 0;
  v_discount integer := 0;
  v_total integer := 0;
  v_tx public.transactions%rowtype;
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

    select *
    into v_catalog_row
    from public.pos_items pi
    where pi.id = v_catalog_id
      and pi.is_active = true;

    if not found then
      raise exception 'Item menu kasir tidak ditemukan atau sudah dinonaktifkan.';
    end if;

    v_resolved_items := v_resolved_items || jsonb_build_array(
      jsonb_build_object(
        'name', v_catalog_row.name,
        'qty', v_qty,
        'price', greatest(0, v_catalog_row.price)
      )
    );
    v_gross := v_gross + (greatest(0, v_catalog_row.price) * v_qty);
  end loop;

  v_discount := least(v_gross, greatest(0, coalesce(p_discount, 0)));
  v_total := greatest(0, v_gross - v_discount);

  v_actor := private.lookup_staff_display_name(v_uid);
  v_shift := public.ensure_active_shift(coalesce(nullif(v_actor, ''), 'Staff Costa Gym'));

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
    discount_amount,
    total_amount,
    recorded_by,
    recorded_by_name
  )
  values (
    private.generate_receipt_no(),
    'Belanja',
    v_customer,
    null,
    null,
    v_shift.id,
    p_payment_method,
    v_qris_url,
    v_resolved_items,
    v_discount,
    v_total,
    v_uid,
    v_actor
  )
  returning * into v_tx;

  return v_tx;
end;
$$;

revoke execute on function public.create_walkin_atomic(text, integer, text, text, integer) from public, anon;
grant execute on function public.create_walkin_atomic(text, integer, text, text, integer) to authenticated;

revoke execute on function public.create_member_atomic(text, text, text, text, timestamptz, timestamptz, integer, text, text, integer) from public, anon;
grant execute on function public.create_member_atomic(text, text, text, text, timestamptz, timestamptz, integer, text, text, integer) to authenticated;

revoke execute on function public.renew_member_atomic(uuid, timestamptz, timestamptz, integer, text, text, text, integer) from public, anon;
grant execute on function public.renew_member_atomic(uuid, timestamptz, timestamptz, integer, text, text, text, integer) to authenticated;

revoke execute on function public.create_pos_sale_atomic(text, text, text, jsonb, integer) from public, anon;
grant execute on function public.create_pos_sale_atomic(text, text, text, jsonb, integer) to authenticated;
