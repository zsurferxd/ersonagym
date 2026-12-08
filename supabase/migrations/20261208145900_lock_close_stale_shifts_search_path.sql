-- Lock mutable search_path on close_stale_shifts (Supabase security advisor 0011)
ALTER FUNCTION public.close_stale_shifts() SET search_path = public, pg_temp;
