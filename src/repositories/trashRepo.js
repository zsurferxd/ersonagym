import { supabase } from '../lib/supabase'
import { formatStaffName } from '../utils/formatters'

const DAY_MS = 24 * 60 * 60 * 1000
const CLEANUP_THROTTLE_MS = 6 * 60 * 60 * 1000

function mapDeletionRequest(row) {
  return {
    id: row.id,
    targetType: row.target_type,
    targetId: row.target_id,
    targetSummary: row.target_summary,
    targetAmount: Number(row.target_amount) || 0,
    reason: row.reason || '',
    status: row.status || 'pending',
    requestedBy: row.requested_by || null,
    requestedByName: formatStaffName(row.requested_by_name),
    reviewedBy: row.reviewed_by || null,
    reviewedByName: formatStaffName(row.reviewed_by_name),
    reviewNotes: row.review_notes || '',
    reviewedAt: row.reviewed_at || null,
    createdAt: row.created_at,
  }
}

function mapTrashVisit(row) {
  return {
    id: row.id,
    targetType: 'visit',
    visitorName: row.visitor_name,
    qty: row.qty,
    unitPrice: row.unit_price,
    totalAmount: Number(row.total_amount) || 0,
    paymentMethod: row.payment_method,
    occurredAt: row.visited_at,
    recordedByName: formatStaffName(row.recorded_by_name),
    deletedAt: row.deleted_at,
    deletedByName: formatStaffName(row.deleted_by_name),
    deleteReason: row.delete_reason || '',
    title: `Pengunjung Harian: ${row.visitor_name || 'Pengunjung'} (${row.qty || 1}x)`,
    category: 'Tiket Harian',
  }
}

function mapTrashTransaction(row) {
  return {
    id: row.id,
    targetType: 'transaction',
    receiptNo: row.receipt_no,
    category: row.category,
    customerName: row.customer_name,
    visitId: row.visit_id || null,
    totalAmount: Number(row.total_amount) || 0,
    paymentMethod: row.payment_method,
    items: Array.isArray(row.items) ? row.items : [],
    occurredAt: row.created_at,
    recordedByName: formatStaffName(row.recorded_by_name),
    deletedAt: row.deleted_at,
    deletedByName: formatStaffName(row.deleted_by_name),
    deleteReason: row.delete_reason || '',
    title: `${row.receipt_no} · ${row.customer_name} (${row.category})`,
  }
}

function mapTrashMemberVisit(row) {
  const memberName = row.members?.name || 'Member'
  const memberCode = row.members?.member_code || ''
  return {
    id: row.id,
    targetType: 'member_visit',
    memberId: row.member_id,
    totalAmount: 0,
    occurredAt: row.visited_at,
    recordedByName: formatStaffName(row.recorded_by_name),
    deletedAt: row.deleted_at,
    deletedByName: formatStaffName(row.deleted_by_name),
    deleteReason: row.delete_reason || '',
    title: `Kunjungan Member: ${memberName}${memberCode ? ` (${memberCode})` : ''}`,
    category: 'Member',
  }
}

export function getTrashDaysUntilPurge(deletedAt) {
  if (!deletedAt) return 90
  const purgeAt = new Date(deletedAt)
  purgeAt.setMonth(purgeAt.getMonth() + 3)
  return Math.max(0, Math.ceil((purgeAt.getTime() - Date.now()) / DAY_MS))
}

export const trashRepo = {
  async getDeletionRequests() {
    const { data, error } = await supabase
      .from('deletion_requests')
      .select(
        'id, target_type, target_id, target_summary, target_amount, reason, status, requested_by, requested_by_name, reviewed_by, reviewed_by_name, review_notes, reviewed_at, created_at'
      )
      .order('created_at', { ascending: false })

    if (error) throw new Error(error.message || 'Gagal memuat permintaan hapus.')
    return (data || []).map(mapDeletionRequest)
  },

  async createDeleteRequest({
    targetType,
    targetId,
    targetSummary,
    targetAmount = 0,
    reason,
  }) {
    const cleanReason = String(reason || '').trim()
    if (cleanReason.length < 3) {
      throw new Error('Isi alasan penghapusan minimal 3 karakter (misal: salah catat).')
    }

    const { data: existingPending } = await supabase
      .from('deletion_requests')
      .select('id')
      .eq('target_type', targetType)
      .eq('target_id', targetId)
      .eq('status', 'pending')
      .maybeSingle()

    if (existingPending?.id) {
      throw new Error('Permintaan hapus untuk data ini sudah dikirim dan menunggu persetujuan Owner.')
    }

    const { data, error } = await supabase
      .from('deletion_requests')
      .insert({
        target_type: targetType,
        target_id: targetId,
        target_summary: String(targetSummary || '').trim() || 'Data riwayat',
        target_amount: Math.max(0, Math.round(Number(targetAmount) || 0)),
        reason: cleanReason,
        status: 'pending',
      })
      .select(
        'id, target_type, target_id, target_summary, target_amount, reason, status, requested_by, requested_by_name, reviewed_by, reviewed_by_name, review_notes, reviewed_at, created_at'
      )
      .single()

    if (error || !data) {
      throw new Error(error?.message || 'Gagal mengirim permintaan hapus ke Owner.')
    }

    return mapDeletionRequest(data)
  },

  async ownerSoftDelete({ targetType, targetId, reason = '' }) {
    const { error } = await supabase.rpc('owner_soft_delete_item', {
      p_target_type: targetType,
      p_target_id: targetId,
      p_reason: String(reason || '').trim(),
    })

    if (error) throw new Error(error.message || 'Gagal memindahkan data ke tong sampah.')
    return true
  },

  async staffSoftDeleteRecent({ targetType, targetId, reason = '' }) {
    const { error } = await supabase.rpc('staff_soft_delete_recent_item', {
      p_target_type: targetType,
      p_target_id: targetId,
      p_reason: String(reason || '').trim(),
    })

    if (error) throw new Error(error.message || 'Gagal menghapus riwayat.')
    return true
  },

  async reviewRequest({ requestId, decision, reviewNotes = '' }) {
    const { error } = await supabase.rpc('owner_review_deletion_request', {
      p_request_id: requestId,
      p_decision: decision,
      p_review_notes: String(reviewNotes || '').trim(),
    })

    if (error) throw new Error(error.message || 'Gagal memproses permintaan hapus.')
    return true
  },

  async restoreItem({ targetType, targetId }) {
    const { error } = await supabase.rpc('owner_restore_deleted_item', {
      p_target_type: targetType,
      p_target_id: targetId,
    })

    if (error) throw new Error(error.message || 'Gagal memulihkan data dari tong sampah.')
    return true
  },

  async getTrashItems() {
    const [visitsRes, txRes, memberVisitsRes] = await Promise.all([
      supabase
        .from('visits')
        .select(
          'id, visitor_name, qty, unit_price, total_amount, payment_method, visited_at, recorded_by_name, deleted_at, deleted_by_name, delete_reason'
        )
        .not('deleted_at', 'is', null)
        .order('deleted_at', { ascending: false }),
      supabase
        .from('transactions')
        .select(
          'id, receipt_no, category, customer_name, visit_id, total_amount, payment_method, items, created_at, recorded_by_name, deleted_at, deleted_by_name, delete_reason'
        )
        .not('deleted_at', 'is', null)
        .order('deleted_at', { ascending: false }),
      supabase
        .from('member_visits')
        .select(
          'id, member_id, visited_at, method, recorded_by_name, deleted_at, deleted_by_name, delete_reason, members(name, member_code)'
        )
        .not('deleted_at', 'is', null)
        .order('deleted_at', { ascending: false }),
    ])

    if (visitsRes.error) {
      throw new Error(visitsRes.error.message || 'Gagal memuat riwayat kunjungan di tong sampah.')
    }
    if (txRes.error) {
      throw new Error(txRes.error.message || 'Gagal memuat transaksi di tong sampah.')
    }
    if (memberVisitsRes.error) {
      throw new Error(
        memberVisitsRes.error.message || 'Gagal memuat kunjungan member di tong sampah.'
      )
    }

    const visits = (visitsRes.data || []).map(mapTrashVisit)
    const transactions = (txRes.data || []).map(mapTrashTransaction)
    const memberVisits = (memberVisitsRes.data || []).map(mapTrashMemberVisit)

    const items = [...visits, ...transactions, ...memberVisits].sort(
      (a, b) => new Date(b.deletedAt) - new Date(a.deletedAt)
    )

    return {
      visits,
      transactions,
      memberVisits,
      items,
    }
  },

  async runClientRetentionCleanup(lastCleanupAt) {
    try {
      if (
        lastCleanupAt &&
        Date.now() - new Date(lastCleanupAt).getTime() < CLEANUP_THROTTLE_MS
      ) {
        return { skipped: true }
      }

      const oneYearAgo = new Date()
      oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1)
      oneYearAgo.setMinutes(oneYearAgo.getMinutes() - 5)
      const oneYearAgoIso = oneYearAgo.toISOString()

      const threeMonthsAgo = new Date()
      threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3)
      threeMonthsAgo.setMinutes(threeMonthsAgo.getMinutes() - 5)
      const threeMonthsAgoIso = threeMonthsAgo.toISOString()

      await Promise.all([
        supabase.from('members').delete().lt('end_date', oneYearAgoIso),
        supabase
          .from('transactions')
          .delete()
          .not('deleted_at', 'is', null)
          .lt('deleted_at', threeMonthsAgoIso),
        supabase
          .from('visits')
          .delete()
          .not('deleted_at', 'is', null)
          .lt('deleted_at', threeMonthsAgoIso),
        supabase
          .from('ledger_entries')
          .delete()
          .not('deleted_at', 'is', null)
          .lt('deleted_at', threeMonthsAgoIso),
        supabase
          .from('member_visits')
          .delete()
          .not('deleted_at', 'is', null)
          .lt('deleted_at', threeMonthsAgoIso),
        supabase
          .from('deletion_requests')
          .delete()
          .in('status', ['approved', 'rejected'])
          .lt('created_at', threeMonthsAgoIso),
      ])

      await supabase.rpc('touch_retention_cleanup')
      return { skipped: false }
    } catch {
      return { skipped: true }
    }
  },
}
