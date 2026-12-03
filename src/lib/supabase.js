import { createClient } from '@supabase/supabase-js'

const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://qpvfgseqxhvkeqkdtmxv.supabase.co'

const SUPABASE_PUBLISHABLE_KEY =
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

/**
 * Fetches every matching row past Supabase PostgREST's default 1,000-row limit.
 */
export async function fetchAllRows(buildQuery, pageSize = 1000) {
  const allRows = []
  let from = 0

  while (true) {
    const to = from + pageSize - 1
    const { data, error } = await buildQuery(from, to)
    if (error) {
      return { data: null, error }
    }
    const batch = data || []
    allRows.push(...batch)
    if (batch.length < pageSize) {
      break
    }
    from += pageSize
  }

  return { data: allRows, error: null }
}
