create or replace function public.create_member_atomic(p_custom_end_date timestamptz,p_name text,p_phone text,
  p_notes text default '',p_photo_url text default null,p_start_date timestamptz default now(),
  p_payment_method text default 'Tunai',p_qris_proof_url text default null,
  p_discount integer default 0,p_request_id uuid default gen_random_uuid()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  args jsonb := jsonb_build_array('member_custom',p_name,p_phone,p_notes,p_start_date,p_custom_end_date,
    p_payment_method,p_discount);
  tx public.transactions;
  result jsonb;
begin
  if p_start_date is null or p_custom_end_date is null
    or not isfinite(p_start_date) or not isfinite(p_custom_end_date) then
    raise exception 'Tanggal mulai dan tanggal berakhir wajib valid.';
  end if;
  if p_custom_end_date < p_start_date then
    raise exception 'Tanggal berakhir tidak boleh lebih awal dari tanggal mulai.';
  end if;

  tx := private.replayed_payment(p_request_id,args);
  if tx.id is not null then return private.member_receipt(tx); end if;
  result := private.create_member_atomic(p_name,p_phone,p_notes,p_photo_url,p_start_date,
    p_custom_end_date,1,p_payment_method,p_qris_proof_url,p_discount);
  perform private.mark_payment((result#>>'{transaction,id}')::uuid,p_request_id,args);
  return result;
end $$;

revoke all on function public.create_member_atomic(timestamptz,text,text,text,text,timestamptz,text,text,integer,uuid)
  from public,anon;
grant execute on function public.create_member_atomic(timestamptz,text,text,text,text,timestamptz,text,text,integer,uuid)
  to authenticated;

create function private.guard_visit_before_membership_start() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (
    select from public.members m where m.id = new.member_id
      -- Renewals replace members.start_date, so use the original period here.
      and (coalesce((m.membership_history->0->>'startDate')::timestamptz, m.start_date)
           at time zone 'Asia/Jakarta')::date >
          (new.visited_at at time zone 'Asia/Jakarta')::date
  ) then
    raise exception 'Masa aktif member belum dimulai.';
  end if;
  return new;
end $$;

create trigger trg_member_visits_guard_start
  before insert on public.member_visits
  for each row execute function private.guard_visit_before_membership_start();
