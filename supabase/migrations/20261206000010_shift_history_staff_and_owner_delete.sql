-- Every active staff member can read shift history. Only the owner can delete
-- a shift record.
drop policy if exists shifts_select_open_or_history on public.shifts;
create policy shifts_select_staff on public.shifts
  for select to authenticated using ((select private.is_active_staff()));

create or replace function public.delete_shift(p_shift_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_owner() then raise exception 'Hanya Owner yang dapat menghapus catatan shift.'; end if;
  delete from public.shifts where id = p_shift_id;
  if not found then raise exception 'Catatan shift tidak ditemukan.'; end if;
end $$;

revoke execute on function public.delete_shift(uuid) from public, anon;
grant execute on function public.delete_shift(uuid) to authenticated;
