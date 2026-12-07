-- Grant edit_members to all active staff by default while keeping the 24h delete lock for staff.
-- Allow Owner via owner_soft_delete_item (app.bypass_tx_guard = 'on') to approve/delete >24h member registration tx.

create or replace function private.has_permission(p_key text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and is_active = true
      and (
        role = 'owner'
        or p_key = 'edit_members'
        or coalesce((permissions ->> p_key)::boolean, false) = true
      )
  );
$function$;

create or replace function private.guard_member_delete()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if old.end_date < (now() - interval '1 year') then
    return old;
  end if;

  if (select auth.uid()) is not null then
    if not (select private.is_active_staff()) then
      raise exception 'Akses ditolak: akun staf tidak aktif.';
    end if;

    if (select private.is_owner())
       and current_setting('app.bypass_tx_guard', true) = 'on' then
      return old;
    end if;

    if old.created_at <= (now() - interval '24 hours') then
      raise exception 'Member yang sudah melewati 1x24 jam sejak pendaftaran terkunci dan tidak dapat dihapus manual (terhapus otomatis bila tidak aktif 1 tahun).';
    end if;
  end if;

  return old;
end;
$function$;

create or replace function private.guard_trash_purge()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if old.deleted_at < now() - interval '3 months' then
    return old;
  end if;

  if (select private.is_owner())
     and current_setting('app.bypass_tx_guard', true) = 'on' then
    return old;
  end if;

  if tg_table_name = 'transactions' then
    if exists (select from public.members where id = old.member_id and created_at > now() - interval '24 hours') then
      return old;
    end if;
  elsif tg_table_name = 'member_visits' then
    if not exists (select from public.members where id = old.member_id)
       or exists (select from public.members where id = old.member_id and created_at > now() - interval '24 hours') then
      return old;
    end if;
  end if;

  raise exception 'Data belum mencapai batas retensi.';
end;
$function$;
