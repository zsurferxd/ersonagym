-- Owner can revoke every logged-in session of a staff account.
create or replace function public.owner_sign_out_staff(p_user_id uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  if not private.is_owner() then
    raise exception 'Akses ditolak: hanya Owner yang dapat mengeluarkan sesi staf.';
  end if;
  if not exists(select from public.profiles where id = p_user_id) then
    raise exception 'Akun staf tidak ditemukan.';
  end if;

  delete from auth.refresh_tokens where user_id = p_user_id;
  get diagnostics v_count = row_count;
  delete from auth.sessions where user_id = p_user_id;
  return v_count;
end $$;

revoke execute on function public.owner_sign_out_staff(uuid) from public, anon;
grant execute on function public.owner_sign_out_staff(uuid) to authenticated;
