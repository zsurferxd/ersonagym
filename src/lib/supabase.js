import { createClient } from '@supabase/supabase-js'

export const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://qpvfgseqxhvkeqkdtmxv.supabase.co'

export const SUPABASE_PUBLISHABLE_KEY =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  'sb_publishable_ila-pvrqtm8Y9-rJC7xQ7g_MYyyKFJG'

export const MEDIA_WORKER_URL =
  import.meta.env.VITE_MEDIA_WORKER_URL || 'https://media-costa.ersona.site'

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
})
