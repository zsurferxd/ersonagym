-- Import members that already exist in the old system. No transaction or
-- membership_periods row is written, so finance history stays clean.
create or replace function public.import_legacy_member(
  p_name text,
  p_phone text,
  p_notes text default '',
  p_start_date timestamptz default null,
  p_end_date timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_phone text := btrim(coalesce(p_phone, ''));
  v_start timestamptz := coalesce(p_start_date, now());
  v_end timestamptz := p_end_date;
  v_member public.members%rowtype;
  v_actor text := private.lookup_staff_display_name(auth.uid());
begin
  if not (select private.is_active_staff())
     or not (select private.has_permission('edit_members')) then
    raise exception 'Akses ditolak: butuh izin edit member.';
  end if;
  if v_name = '' or v_phone = '' then
    raise exception 'Nama dan nomor HP member wajib diisi.';
  end if;
  if v_end is null then
    raise exception 'Tanggal berakhir wajib diisi.';
  end if;
  if v_end < v_start then
    raise exception 'Tanggal berakhir tidak boleh lebih awal dari tanggal mulai.';
  end if;

  insert into public.members (
    member_code, card_token, name, phone, notes, photo_url,
    start_date, end_date, membership_history, created_by, created_by_name
  )
  values (
    '', '', v_name, v_phone, btrim(coalesce(p_notes, '')), null,
    v_start, v_end,
    jsonb_build_array(jsonb_build_object(
      'startDate', v_start,
      'endDate', v_end,
      'note', 'Member lama (migrasi sistem)'
    )),
    auth.uid(), v_actor
  )
  returning * into v_member;

  return to_jsonb(v_member);
end $$;

grant execute on function public.import_legacy_member(text, text, text, timestamptz, timestamptz)
  to authenticated;
