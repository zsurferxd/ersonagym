-- Phone numbers may be corrected by any active staff without edit_members;
-- name/notes/code/token still need the edit_members permission.
create or replace function private.guard_member_update()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
     and coalesce(current_setting('app.bypass_member_guard', true), '') <> 'on' then
    if (
      new.name is distinct from old.name
      or new.notes is distinct from old.notes
      or new.member_code is distinct from old.member_code
      or new.card_token is distinct from old.card_token
    ) and not (select private.has_permission('edit_members')) then
      raise exception 'Izin edit_members diperlukan untuk mengubah data profil member.';
    end if;

    if new.end_date < old.end_date
       and old.created_at <= (now() - interval '24 hours') then
      raise exception 'Masa aktif member hanya dapat dikurangi dalam 24 jam pertama setelah pendaftaran. Setelah lewat 1 hari, pengurangan masa aktif terkunci.';
    end if;
  end if;
  return new;
end;
$$;
