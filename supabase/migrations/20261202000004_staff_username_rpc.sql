-- Owner-only RPC to rename a staff username across profiles, auth.users, and auth.identities

create or replace function public.owner_update_staff_username(
  p_user_id uuid,
  p_username text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clean text := regexp_replace(lower(btrim(coalesce(p_username, ''))), '[^a-z0-9._-]', '', 'g');
  v_email text;
  v_current text;
begin
  if not (select private.is_owner()) then
    raise exception 'Akses ditolak: khusus akun Owner aktif.';
  end if;

  if char_length(v_clean) < 3 then
    raise exception 'Username minimal 3 karakter (huruf, angka, titik, atau garis).';
  end if;

  select pr.username
  into v_current
  from public.profiles pr
  where pr.id = p_user_id;

  if not found then
    raise exception 'Akun karyawan tidak ditemukan.';
  end if;

  if v_clean = v_current then
    return v_clean;
  end if;

  if exists (
    select 1
    from public.profiles pr
    where pr.username = v_clean
      and pr.id <> p_user_id
  ) then
    raise exception 'Username "%" sudah digunakan.', v_clean;
  end if;

  v_email := v_clean || '@costagym.local';

  update public.profiles
  set username = v_clean
  where id = p_user_id;

  update auth.users
  set
    email = v_email,
    raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('username', v_clean),
    updated_at = now()
  where id = p_user_id;

  update auth.identities
  set
    identity_data = coalesce(identity_data, '{}'::jsonb) || jsonb_build_object('email', v_email),
    updated_at = now()
  where user_id = p_user_id
    and provider = 'email';

  return v_clean;
end;
$$;

revoke execute on function public.owner_update_staff_username(uuid, text) from public, anon;
grant execute on function public.owner_update_staff_username(uuid, text) to authenticated;
