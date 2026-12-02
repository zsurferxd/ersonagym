-- Enable Supabase Realtime on operational tables for instant multi-PC sync
do $$
declare
  v_table text;
  v_tables text[] := array[
    'members',
    'member_visits',
    'membership_periods',
    'visits',
    'transactions',
    'pos_items',
    'shifts',
    'ledger_entries',
    'deletion_requests',
    'settings'
  ];
begin
  foreach v_table in array v_tables loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = v_table
    ) then
      execute format('alter publication supabase_realtime add table public.%I', v_table);
    end if;
  end loop;
end;
$$;
