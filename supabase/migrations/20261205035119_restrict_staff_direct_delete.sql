alter function public.staff_soft_delete_recent_item(text, uuid, text) set schema private;
revoke execute on function private.staff_soft_delete_recent_item(text, uuid, text)
  from public, anon, authenticated;

create function public.staff_soft_delete_recent_item(
  p_target_type text, p_target_id uuid, p_reason text default ''
) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_permission('edit_transactions') then
    raise exception 'Izin edit transaksi diperlukan untuk menghapus langsung. Ajukan permintaan hapus ke Owner.';
  end if;

  return private.staff_soft_delete_recent_item(p_target_type, p_target_id, p_reason);
end;
$$;

revoke execute on function public.staff_soft_delete_recent_item(text, uuid, text) from public, anon;
grant execute on function public.staff_soft_delete_recent_item(text, uuid, text) to authenticated;
