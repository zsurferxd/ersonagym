-- Support deleting renewal periods stored in either membership_periods or legacy members.membership_history JSONB (within 5 days).

DROP FUNCTION IF EXISTS public.delete_membership_period_atomic(uuid);

CREATE OR REPLACE FUNCTION public.delete_membership_period_atomic(
  p_member_id uuid,
  p_period_id uuid DEFAULT NULL,
  p_history_index integer DEFAULT NULL
)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
declare
  v_member public.members;
  v_period public.membership_periods;
  v_remaining_count integer;
  v_prev_start timestamptz;
  v_prev_end timestamptz;
  v_hist jsonb;
  v_entry jsonb;
  v_entry_ref_time timestamptz;
  v_new_hist jsonb;
  v_last_entry jsonb;
begin
  if not private.has_permission('edit_members') then
    raise exception 'Izin edit member diperlukan.';
  end if;

  select * into strict v_member
  from public.members
  where id = p_member_id
  for update;

  if p_period_id is not null then
    select * into v_period
    from public.membership_periods
    where id = p_period_id
      and member_id = p_member_id
    for update;

    if not found then
      raise exception 'Riwayat perpanjangan tidak ditemukan.';
    end if;

    if v_period.action_type <> 'renew' then
      raise exception 'Hanya riwayat perpanjangan yang bisa dihapus. Untuk member baru gunakan Hapus Member (<5 Hari).';
    end if;

    if v_period.created_at <= clock_timestamp() - interval '5 days' then
      raise exception 'Batas hapus perpanjangan 5 hari telah habis.';
    end if;

    select count(*)::integer into v_remaining_count
    from public.membership_periods
    where member_id = p_member_id
      and id <> p_period_id;

    if v_remaining_count < 1 then
      raise exception 'Member harus memiliki minimal 1 periode aktif.';
    end if;

    delete from public.membership_periods where id = p_period_id;

    select mp.start_date, mp.end_date into v_prev_start, v_prev_end
    from public.membership_periods mp
    where mp.member_id = p_member_id
    order by mp.end_date desc
    limit 1;

    v_hist := coalesce(v_member.membership_history, '[]'::jsonb);
    if jsonb_typeof(v_hist) = 'array' and jsonb_array_length(v_hist) > 1 then
      select coalesce(jsonb_agg(elem order by ord), '[]'::jsonb)
      into v_new_hist
      from jsonb_array_elements(v_hist) with ordinality as t(elem, ord)
      where ord <> (
        select ord2
        from jsonb_array_elements(v_hist) with ordinality as t2(elem2, ord2)
        where ord2 > 1
          and (elem2->>'endDate')::timestamptz = v_period.end_date
        order by ord2 desc
        limit 1
      );
      if v_new_hist is not null then
        v_hist := v_new_hist;
      end if;
    end if;

    perform set_config('app.bypass_member_guard', 'on', true);
    update public.members
    set start_date = coalesce(v_prev_start, start_date),
        end_date = coalesce(v_prev_end, end_date),
        membership_history = v_hist
    where id = p_member_id;
    perform set_config('app.bypass_member_guard', 'off', true);

    return v_prev_end;

  elsif p_history_index is not null then
    v_hist := coalesce(v_member.membership_history, '[]'::jsonb);
    if jsonb_typeof(v_hist) <> 'array' or jsonb_array_length(v_hist) <= 1 then
      raise exception 'Member harus memiliki minimal 1 periode aktif.';
    end if;

    if p_history_index < 1 or p_history_index >= jsonb_array_length(v_hist) then
      raise exception 'Hanya riwayat perpanjangan yang bisa dihapus.';
    end if;

    v_entry := v_hist -> p_history_index;
    v_entry_ref_time := coalesce(
      nullif(v_entry->>'createdAt', '')::timestamptz,
      nullif(v_entry->>'startDate', '')::timestamptz
    );

    if v_entry_ref_time is not null and v_entry_ref_time <= clock_timestamp() - interval '5 days' then
      raise exception 'Batas hapus perpanjangan 5 hari telah habis.';
    end if;

    select coalesce(jsonb_agg(elem order by ord), '[]'::jsonb)
    into v_new_hist
    from jsonb_array_elements(v_hist) with ordinality as t(elem, ord)
    where (ord - 1) <> p_history_index;

    select elem into v_last_entry
    from jsonb_array_elements(v_new_hist) as t(elem)
    order by nullif(elem->>'endDate', '')::timestamptz desc nulls last
    limit 1;

    v_prev_start := nullif(v_last_entry->>'startDate', '')::timestamptz;
    v_prev_end := nullif(v_last_entry->>'endDate', '')::timestamptz;

    perform set_config('app.bypass_member_guard', 'on', true);
    update public.members
    set start_date = coalesce(v_prev_start, start_date),
        end_date = coalesce(v_prev_end, end_date),
        membership_history = v_new_hist
    where id = p_member_id;
    perform set_config('app.bypass_member_guard', 'off', true);

    return v_prev_end;
  else
    raise exception 'Parameter periode tidak valid.';
  end if;
end;
$function$;

REVOKE ALL ON FUNCTION public.delete_membership_period_atomic(uuid, uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_membership_period_atomic(uuid, uuid, integer) TO authenticated;
