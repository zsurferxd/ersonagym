import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const DEFAULT_PERMISSIONS = {
  dashboard: false,
  view_shift_history: false,
  edit_members: false,
  edit_transactions: false,
  manage_pricing: false,
}

const OWNER_PERMISSIONS = {
  dashboard: true,
  view_shift_history: true,
  edit_members: true,
  edit_transactions: true,
  manage_pricing: true,
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function normalizeUsername(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
}

function sanitizePermissions(role: string, raw: Record<string, unknown> | undefined) {
  if (role === 'owner') return { ...OWNER_PERMISSIONS }
  return {
    dashboard: Boolean(raw?.dashboard),
    view_shift_history: Boolean(raw?.view_shift_history),
    edit_members: Boolean(raw?.edit_members),
    edit_transactions: Boolean(raw?.edit_transactions),
    manage_pricing: Boolean(raw?.manage_pricing),
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405)
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: 'Server configuration incomplete.' }, 500)
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    const authHeader = req.headers.get('Authorization') || ''
    const token = authHeader.replace(/^Bearer\s+/i, '').trim()
    if (!token) {
      return jsonResponse({ error: 'Token otentikasi diperlukan.' }, 401)
    }

    const { data: userData, error: userErr } = await adminClient.auth.getUser(token)
    if (userErr || !userData?.user) {
      return jsonResponse({ error: 'Sesi tidak valid atau kadaluarsa.' }, 401)
    }

    const callerId = userData.user.id
    const { data: callerProfile, error: profErr } = await adminClient
      .from('profiles')
      .select('id, role, is_active')
      .eq('id', callerId)
      .single()

    if (profErr || !callerProfile || !callerProfile.is_active || callerProfile.role !== 'owner') {
      return jsonResponse({ error: 'Akses ditolak: khusus akun Owner aktif.' }, 403)
    }

    const body = await req.json()
    const action = String(body?.action || '').trim()

    if (action === 'list') {
      const { data, error } = await adminClient
        .from('profiles')
        .select('id, username, full_name, role, permissions, is_active, created_at, updated_at')
        .order('created_at', { ascending: true })
      if (error) return jsonResponse({ error: error.message }, 400)
      return jsonResponse({ staff: data || [] })
    }

    if (action === 'create') {
      const username = normalizeUsername(body?.username)
      const fullName = String(body?.fullName || '').trim()
      const password = String(body?.password || '')
      const role = body?.role === 'owner' ? 'owner' : 'kasir'
      const permissions = sanitizePermissions(role, body?.permissions)

      if (username.length < 3) {
        return jsonResponse({ error: 'Username minimal 3 karakter (huruf/angka/titik/garis).' }, 400)
      }
      if (!fullName) {
        return jsonResponse({ error: 'Nama lengkap wajib diisi.' }, 400)
      }
      if (password.length < 6) {
        return jsonResponse({ error: 'Password minimal 6 karakter.' }, 400)
      }

      const { data: existing } = await adminClient
        .from('profiles')
        .select('id')
        .eq('username', username)
        .maybeSingle()

      if (existing) {
        return jsonResponse({ error: `Username "${username}" sudah digunakan.` }, 409)
      }

      const email = `${username}@costagym.local`
      const { data: createdAuth, error: authErr } = await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { username, full_name: fullName },
      })

      if (authErr || !createdAuth?.user) {
        return jsonResponse({ error: authErr?.message || 'Gagal membuat akun auth.' }, 400)
      }

      const { data: insertedProfile, error: insertErr } = await adminClient
        .from('profiles')
        .insert({
          id: createdAuth.user.id,
          username,
          full_name: fullName,
          role,
          permissions: role === 'owner' ? OWNER_PERMISSIONS : permissions ?? DEFAULT_PERMISSIONS,
          is_active: true,
        })
        .select()
        .single()

      if (insertErr) {
        await adminClient.auth.admin.deleteUser(createdAuth.user.id)
        return jsonResponse({ error: insertErr.message }, 400)
      }

      return jsonResponse({ staff: insertedProfile }, 201)
    }

    if (action === 'update') {
      const userId = String(body?.userId || '').trim()
      if (!userId) return jsonResponse({ error: 'ID staf wajib disertakan.' }, 400)

      const { data: target, error: targetErr } = await adminClient
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .single()

      if (targetErr || !target) {
        return jsonResponse({ error: 'Akun staf tidak ditemukan.' }, 404)
      }

      const nextRole = body?.role === 'owner' ? 'owner' : body?.role === 'kasir' ? 'kasir' : target.role
      const nextActive = typeof body?.isActive === 'boolean' ? body.isActive : target.is_active
      const nextName = typeof body?.fullName === 'string' && body.fullName.trim() ? body.fullName.trim() : target.full_name
      const nextPermissions = sanitizePermissions(nextRole, body?.permissions ?? target.permissions)

      if (userId === callerId && (nextRole !== 'owner' || !nextActive)) {
        return jsonResponse({ error: 'Akun Owner yang sedang login tidak boleh dinonaktifkan atau diturunkan rolenya.' }, 400)
      }

      if (typeof body?.password === 'string' && body.password.length > 0) {
        if (body.password.length < 6) {
          return jsonResponse({ error: 'Password baru minimal 6 karakter.' }, 400)
        }
        const { error: pwErr } = await adminClient.auth.admin.updateUserById(userId, {
          password: body.password,
        })
        if (pwErr) return jsonResponse({ error: pwErr.message }, 400)
      }

      const { data: updated, error: updateErr } = await adminClient
        .from('profiles')
        .update({
          full_name: nextName,
          role: nextRole,
          permissions: nextPermissions,
          is_active: nextActive,
        })
        .eq('id', userId)
        .select()
        .single()

      if (updateErr) return jsonResponse({ error: updateErr.message }, 400)
      return jsonResponse({ staff: updated })
    }

    if (action === 'delete') {
      const userId = String(body?.userId || '').trim()
      if (!userId) return jsonResponse({ error: 'ID staf wajib disertakan.' }, 400)
      if (userId === callerId) {
        return jsonResponse({ error: 'Tidak dapat menghapus akun yang sedang login.' }, 400)
      }

      const { error: delErr } = await adminClient.auth.admin.deleteUser(userId)
      if (delErr) return jsonResponse({ error: delErr.message }, 400)
      return jsonResponse({ deleted: true, userId })
    }

    return jsonResponse({ error: 'Aksi tidak dikenali.' }, 400)
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : 'Internal error' }, 500)
  }
})
