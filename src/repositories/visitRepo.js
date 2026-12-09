import { uploadPaymentProofs } from '../lib/mediaClient'
import { fetchAllRows, supabase } from '../lib/supabase'
import { formatStaffName, getLocalDateKey } from '../utils/formatters'
import { mapTransaction } from './posRepo'

function mapVisit(row) {
  return {
    id: row.id,
    visitorName: row.visitor_name,
    note: row.note || '',
    qty: row.qty,
    unitPrice: row.unit_price,
    discountAmount: Number(row.discount_amount) || 0,
    totalAmount: row.total_amount,
    items: Array.isArray(row.items) ? row.items : [],
    paymentMethod: row.payment_method,
    qrisProofUrl: row.qris_proof_url || null,
    visitedAt: row.visited_at,
    shiftId: row.shift_id || null,
    recordedBy: row.recorded_by || null,
    recordedByName: formatStaffName(row.recorded_by_name),
    deletedAt: row.deleted_at || null,
    deletedByName: formatStaffName(row.deleted_by_name),
    deleteReason: row.delete_reason || '',
  }
}

export const visitRepo = {
  async getAll() {
    const { data, error } = await fetchAllRows((from, to) =>
      supabase
        .from('visits')
        .select(
          'id, visitor_name, note, qty, unit_price, discount_amount, total_amount, items, payment_method, qris_proof_url, visited_at, shift_id, recorded_by, recorded_by_name'
        )
        .is('deleted_at', null)
        .order('visited_at', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to)
    )

    if (error) throw new Error(error.message || 'Gagal memuat riwayat pengunjung.')
    return (data || []).map(mapVisit)
  },

  getVisitsInRangeFromList(allVisits = [], startKey, endKey) {
    return allVisits.filter((v) => {
      const key = getLocalDateKey(v.visitedAt)
      return key >= startKey && key <= endKey
    })
  },

  getVisitorCountInRangeFromList(allVisits = [], startKey, endKey) {
    return this.getVisitsInRangeFromList(allVisits, startKey, endKey).reduce(
      (sum, v) => sum + (v.qty || 1),
      0
    )
  },

  async createWalkIn({ requestId, visitorName, note = '', qty = 1, breakdown = null, paymentMethod, qrisProofWebp = null, discountAmount = 0 }) {
    const count = Math.max(1, Math.round(Number(qty) || 1))
    const labelName = visitorName?.trim() || 'Pengunjung Harian'

    const qrisProofUrl = ['QRIS', 'Transfer'].includes(paymentMethod)
      ? await uploadPaymentProofs(qrisProofWebp)
      : null

    const { data, error } = await supabase.rpc('create_walkin_atomic', {
      p_request_id: requestId,
      p_visitor_name: labelName,
      p_note: note?.trim() || '',
      p_qty: count,
      p_payment_method: paymentMethod,
      p_qris_proof_url: qrisProofUrl,
      p_discount: Math.max(0, Math.round(Number(discountAmount) || 0)),
      p_breakdown: Array.isArray(breakdown) && breakdown.length > 0 ? breakdown : null,
    })

    if (error || !data?.visit || !data?.transaction) {
      throw new Error(error?.message || 'Gagal mencatat pengunjung harian.')
    }

    return {
      visit: mapVisit(data.visit),
      transaction: mapTransaction(data.transaction),
    }
  },

  async attachQrisProof(visitId, qrisProofWebp) {
    const qrisProofUrl = await uploadPaymentProofs(qrisProofWebp)
    const { error } = await supabase.rpc('attach_payment_proof', {
      p_id: visitId, p_is_visit: true, p_url: qrisProofUrl,
    })

    if (error) throw new Error(error.message || 'Gagal menyimpan bukti pembayaran.')
  },
}
