-- Grant table privileges to authenticated role for newly added tables
grant select, insert, update, delete on public.membership_periods to authenticated;
grant select, insert, update, delete on public.deletion_requests to authenticated;
