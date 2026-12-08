import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-scanner-key',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders })
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method tidak diizinkan.' }, 405)
  }

  const rawKey = (req.headers.get('x-scanner-key') || '').trim()
  if (rawKey.length < 16) {
    return jsonResponse({ error: 'Device API Key wajib diisi.' }, 401)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: 'Konfigurasi server tidak lengkap.' }, 500)
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const keyHash = await sha256Hex(rawKey)
  const { data: device, error: deviceErr } = await admin
    .from('scanner_devices')
    .select('id, name, is_active')
    .eq('key_hash', keyHash)
    .maybeSingle()

  if (deviceErr) {
    return jsonResponse({ error: 'Gagal memverifikasi Device API Key.' }, 500)
  }
  if (!device || !device.is_active) {
    return jsonResponse({ error: 'Device API Key tidak valid atau sudah dinonaktifkan.' }, 401)
  }

  await admin
    .from('scanner_devices')
    .update({ last_seen_at: new Date().toISOString() })
    .eq('id', device.id)

  let payload: Record<string, unknown> = {}
  try {
    payload = (await req.json()) as Record<string, unknown>
  } catch {
    payload = {}
  }

  if (payload.action === 'ping') {
    return jsonResponse({ ok: true, deviceName: device.name })
  }

  const tokenOrCode = typeof payload.token_or_code === 'string' ? payload.token_or_code : ''
  const method = payload.method === 'manual' ? 'manual' : 'qr'
  const force = Boolean(payload.force)

  const { data: visitResult, error: rpcErr } = await admin.rpc('record_member_visit_by_device', {
    p_token_or_code: tokenOrCode,
    p_device_name: device.name,
    p_method: method,
    p_force: force,
  })

  if (rpcErr) {
    return jsonResponse({ error: rpcErr.message || 'Gagal mencatat kunjungan.' }, 500)
  }

  return jsonResponse(visitResult)
})
