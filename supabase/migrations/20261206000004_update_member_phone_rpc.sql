-- Any active staff can correct a member's phone number without edit_members.
create or replace function public.update_member_phone(p_member_id uuid, p_phone text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_phone text := btrim(coalesce(p_phone, ''));
  v_member public.members%rowtype;
begin
  if not (select private.is_active_staff()) then
    raise exception 'Akses ditolak: akun staf tidak aktif atau belum login.';
  end if;
  if v_phone = '' then
    raise exception 'Nomor HP wajib diisi.';
  end if;

  update public.members set phone = v_phone
    where id = p_member_id
    returning * into v_member;

  if not found then
    raise exception 'Member tidak ditemukan.';
  end if;
  return to_jsonb(v_member);
end $$;

grant execute on function public.update_member_phone(uuid, text) to authenticated;
