import { uploadWebpToR2 } from '../lib/mediaClient'
import { supabase } from '../lib/supabase'
import { formatStaffName, getLocalDateKey } from '../utils/formatters'
import { posRepo } from './posRepo'
import { settingsRepo } from './settingsRepo'
import { shiftRepo } from './shiftRepo'

function mapVisit(row) {
  return {
    id: row.id,
    visitorName: row.visitor_name,
    qty: row.qty,
    unitPrice: row.unit_price,
    totalAmount: row.total_amount,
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
    const { data, error } = await supabase
      .from('visits')
      .select(
        'id, visitor_name, qty, unit_price, total_amount, payment_method, qris_proof_url, visited_at, shift_id, recorded_by, recorded_by_name'
      )
      .is('deleted_at', null)
      .order('visited_at', { ascending: false })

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

  async createWalkIn({ visitorName, qty = 1, paymentMethod, qrisProofWebp = null }) {
    const count = Math.max(1, Number(qty) || 1)
    const labelName = visitorName?.trim() || 'Pengunjung Harian'

    const [settings, activeShift, qrisProofUrl, authData] = await Promise.all([
      settingsRepo.getSettings(),
      shiftRepo.getActiveShift(),
      paymentMethod === 'QRIS' && qrisProofWebp
        ? uploadWebpToR2(qrisProofWebp, 'qris')
        : Promise.resolve(null),
      supabase.auth.getUser(),
    ])

    const unitPrice = settings.walkinPrice
    const totalAmount = count * unitPrice

    const { data: inserted, error } = await supabase
      .from('visits')
      .insert({
        visitor_name: labelName,
        qty: count,
        unit_price: unitPrice,
        total_amount: totalAmount,
        payment_method: paymentMethod,
        qris_proof_url: qrisProofUrl,
        shift_id: activeShift?.id || null,
        recorded_by: authData?.data?.user?.id || null,
      })
      .select(
        'id, visitor_name, qty, unit_price, total_amount, payment_method, qris_proof_url, visited_at, shift_id, recorded_by, recorded_by_name'
      )
      .single()

    if (error || !inserted) {
      throw new Error(error?.message || 'Gagal mencatat pengunjung harian.')
    }

    const transaction = await posRepo.recordTransaction({
      category: 'Tiket Harian',
      customerName: labelName,
      memberId: null,
      visitId: inserted.id,
      paymentMethod,
      qrisProofUrl,
      items: [
        {
          name: 'Tiket Harian Gym',
          qty: count,
          price: unitPrice,
        },
      ],
    })

    return { visit: mapVisit(inserted), transaction }
  },

  async attachQrisProof(visitId, qrisProofWebp) {
    const qrisProofUrl = qrisProofWebp ? await uploadWebpToR2(qrisProofWebp, 'qris') : null
    const { data, error } = await supabase
      .from('visits')
      .update({ qris_proof_url: qrisProofUrl })
      .eq('id', visitId)
      .select(
        'id, visitor_name, qty, unit_price, total_amount, payment_method, qris_proof_url, visited_at, shift_id, recorded_by, recorded_by_name'
      )
      .single()

    if (error) throw new Error(error.message || 'Gagal menyimpan bukti QRIS.')
    return mapVisit(data)
  },
}
