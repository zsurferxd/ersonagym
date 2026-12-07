-- #20: Revoke anon execute on staff-only RPCs (keep get_public_member_card open for anon)
revoke execute on function public.import_legacy_member(text, text, text, timestamptz, timestamptz) from public, anon;
revoke execute on function public.update_member_phone(uuid, text) from public, anon;
revoke execute on function public.close_stale_shifts() from public, anon;
