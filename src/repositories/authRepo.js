import { supabase } from '../lib/supabase'
import { isWithinOneHour } from '../utils/formatters'

const STAFF_EMAIL_DOMAIN = 'costagym.local'

export function normalizePermissions(role, permissions = {}) {
  if (role === 'owner') {
    return {
      dashboard: true,
      view_shift_history: true,
      edit_members: true,
      edit_transactions: true,
      manage_pricing: true,
    }
  }
  return {
    dashboard: Boolean(permissions?.dashboard),
    view_shift_history: Boolean(permissions?.view_shift_history),
    edit_members: Boolean(permissions?.edit_members),
    edit_transactions: Boolean(permissions?.edit_transactions),
    manage_pricing: Boolean(permissions?.manage_pricing),
  }
}

export function hasStaffPermission(profile, permKey) {
  if (!profile || !profile.isActive) return false
  if (profile.role === 'owner') return true
  return Boolean(profile.permissions?.[permKey])
}

export function canDirectDeleteHistory(profile, occurredAt) {
  return Boolean(profile?.isActive) &&
    (hasStaffPermission(profile, 'edit_transactions') || isWithinOneHour(occurredAt))
}

export function canDirectDeleteMembershipTx(profile, occurredAt) {
  if (!profile?.isActive) return false
  if (hasStaffPermission(profile, 'edit_transactions')) return true
  if (!occurredAt) return false
  const ms = Date.parse(occurredAt)
  if (Number.isNaN(ms)) return false
  const diff = Date.now() - ms
  return diff >= 0 && diff < 24 * 60 * 60 * 1000
}

function mapProfile(row) {
  if (!row) return null
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    role: row.role === 'owner' ? 'owner' : 'kasir',
    permissions: normalizePermissions(row.role, row.permissions),
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

async function extractFunctionError(error, data, fallback) {
  if (data?.error) return data.error
  if (error?.context && typeof error.context.json === 'function') {
    try {
      const payload = await error.context.json()
      if (payload?.error) return payload.error
    } catch {
      // Ignore parse failures
    }
  }
  return error?.message || fallback
}

export const authRepo = {
  async signInWithUsername(username, password) {
    const clean = String(username || '')
      .trim()
      .toLowerCase()
    if (!clean || !password) {
      throw new Error('Username dan password wajib diisi.')
    }

    const email = `${clean}@${STAFF_EMAIL_DOMAIN}`
    const { data, error } = await supabase.auth.signInWithPassword({ email, password })
    if (error || !data?.user) {
      throw new Error('Username atau password tidak sesuai.')
    }

    const { data: profileRow, error: profErr } = await supabase
      .from('profiles')
      .select('id, username, full_name, role, permissions, is_active, created_at, updated_at')
      .eq('id', data.user.id)
      .single()

    if (profErr || !profileRow || !profileRow.is_active) {
      await supabase.auth.signOut()
      throw new Error('Akun staf belum aktif atau tidak memiliki akses operasional.')
    }

    return { user: data.user, profile: mapProfile(profileRow) }
  },

  async getSessionProfile() {
    const {
      data: { session },
    } = await supabase.auth.getSession()

    if (!session?.user) return null

    const { data: profileRow, error } = await supabase
      .from('profiles')
      .select('id, username, full_name, role, permissions, is_active, created_at, updated_at')
      .eq('id', session.user.id)
      .single()

    if (error || !profileRow || !profileRow.is_active) {
      await supabase.auth.signOut()
      return null
    }

    return {
      user: session.user,
      profile: mapProfile(profileRow),
      accessToken: session.access_token,
    }
  },

  async refreshCurrentProfile(userId) {
    if (!userId) return null
    const { data: profileRow, error } = await supabase
      .from('profiles')
      .select('id, username, full_name, role, permissions, is_active, created_at, updated_at')
      .eq('id', userId)
      .maybeSingle()

    if (error) throw new Error(error.message || 'Gagal memeriksa status akun staf.')
    if (!profileRow || !profileRow.is_active) return null
    return mapProfile(profileRow)
  },

  async signOut() {
    await supabase.auth.signOut({ scope: 'local' })
  },

  async listStaff() {
    const { data, error } = await supabase.functions.invoke('manage-staff', {
      body: { action: 'list' },
    })
    if (error || data?.error) {
      throw new Error(await extractFunctionError(error, data, 'Gagal memuat daftar staf.'))
    }
    return (data?.staff || []).map(mapProfile)
  },

  async createStaff(payload) {
    const { data, error } = await supabase.functions.invoke('manage-staff', {
      body: { action: 'create', ...payload },
    })
    if (error || data?.error) {
      throw new Error(await extractFunctionError(error, data, 'Gagal membuat akun staf.'))
    }
    return mapProfile(data?.staff)
  },

  async updateStaff(payload) {
    const { data, error } = await supabase.functions.invoke('manage-staff', {
      body: { action: 'update', ...payload },
    })
    if (error || data?.error) {
      throw new Error(await extractFunctionError(error, data, 'Gagal memperbarui akun staf.'))
    }

    let updatedRow = data?.staff
    if (
      typeof payload?.username === 'string' &&
      payload.username.trim() &&
      payload.username.trim().toLowerCase() !== updatedRow?.username
    ) {
      const { data: nextUsername, error: rpcErr } = await supabase.rpc(
        'owner_update_staff_username',
        {
          p_user_id: payload.userId,
          p_username: payload.username.trim(),
        }
      )
      if (rpcErr) {
        throw new Error(rpcErr.message || 'Gagal memperbarui username karyawan.')
      }
      if (updatedRow && nextUsername) {
        updatedRow = { ...updatedRow, username: nextUsername }
      }
    }

    return mapProfile(updatedRow)
  },

  async deleteStaff(userId) {
    const { data, error } = await supabase.functions.invoke('manage-staff', {
      body: { action: 'delete', userId },
    })
    if (error || data?.error) {
      throw new Error(await extractFunctionError(error, data, 'Gagal menghapus akun staf.'))
    }
    return true
  },
}
