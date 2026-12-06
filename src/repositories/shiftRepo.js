import { fetchAllRows, supabase } from '../lib/supabase'

function emptyCategoryStats() {
  return {
    txCount: 0,
    qty: 0,
    total: 0,
    tunai: 0,
    qris: 0,
    transfer: 0,
    details: [],
  }
}

function mapShift(row) {
  if (!row) return null
  return {
    id: row.id,
    cashierUserId: row.cashier_user_id || null,
    cashierName: row.cashier_name,
    shiftLabel: row.shift_label || 'Shift Harian',
    timeRange: row.time_range || '',
    openedAt: row.opened_at,
    closedAt: row.closed_at || null,
    openingCash: Number(row.opening_cash) || 0,
    cashTotal: Number(row.cash_total) || 0,
    qrisTotal: Number(row.qris_total) || 0,
    transferTotal: Number(row.transfer_total) || 0,
    expectedCash: Number(row.expected_cash) || 0,
    actualCash:
      row.actual_cash !== null && row.actual_cash !== undefined ? Number(row.actual_cash) : null,
    variance: row.variance !== null && row.variance !== undefined ? Number(row.variance) : null,
    notes: row.notes || '',
    status: row.status,
  }
}

export const shiftRepo = {
  async getShifts() {
    const { data, error } = await fetchAllRows((from, to) =>
      supabase
        .from('shifts')
        .select('*')
        .is('deleted_at', null)
        .order('opened_at', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to)
    )

    if (error) {
      if (error.code === '42501') return []
      throw new Error(error.message || 'Gagal memuat catatan shift.')
    }
    return (data || []).map(mapShift)
  },

  async deleteShift(shiftId) {
    const { error } = await supabase.rpc('delete_shift', { p_shift_id: shiftId })
    if (error) throw new Error(error.message || 'Gagal menghapus catatan shift.')
  },

  async recordShift({ date, startTime, endTime, openingCash, actualCash, notes = '' }) {
    const { data, error } = await supabase.rpc('record_shift', {
      p_date: date,
      p_start_time: startTime,
      p_end_time: endTime,
      p_opening_cash: Math.max(0, Math.round(Number(openingCash) || 0)),
      p_actual_cash: Math.max(0, Math.round(Number(actualCash) || 0)),
      p_notes: String(notes || '').trim(),
    })
    if (error || !data) {
      throw new Error(error?.message || 'Gagal menyimpan catatan shift.')
    }
    return mapShift(data)
  },

  computeShiftSummary(shift, transactions = [], expenses = []) {
    if (!shift) return null
    const start = Date.parse(shift.openedAt)
    const end = shift.closedAt ? Date.parse(shift.closedAt) : Infinity
    const inRange = (iso) => {
      const at = Date.parse(iso)
      return at >= start && at < end
    }
    const cashExpenseTotal = expenses
      .filter((e) => e.paymentMethod === 'Tunai' && inRange(e.createdAt))
      .reduce((sum, e) => sum + e.amount, 0)
    const txs = transactions.filter((tx) => {
      if (tx.shiftId === shift.id) return true
      if (tx.shiftId || !shift.closedAt) return false
      return inRange(tx.createdAt)
    })

    let cashTotal = 0
    let qrisTotal = 0
    let transferTotal = 0

    const byCategory = {
      tiketHarian: emptyCategoryStats(),
      membership: emptyCategoryStats(),
      belanja: emptyCategoryStats(),
    }

    txs.forEach((tx) => {
      const qtySum = (tx.items || []).reduce((s, i) => s + (i.qty || 1), 0)
      const bucket =
        tx.category === 'Tiket Harian'
          ? byCategory.tiketHarian
          : tx.category === 'Membership'
            ? byCategory.membership
            : byCategory.belanja

      bucket.txCount += 1
      bucket.qty += qtySum
      bucket.total += tx.totalAmount
      bucket.details.push(tx)

      if (tx.paymentMethod === 'Tunai') {
        cashTotal += tx.totalAmount
        bucket.tunai += tx.totalAmount
      } else if (tx.paymentMethod === 'QRIS') {
        qrisTotal += tx.totalAmount
        bucket.qris += tx.totalAmount
      } else if (tx.paymentMethod === 'Transfer') {
        transferTotal += tx.totalAmount
        bucket.transfer += tx.totalAmount
      }
    })

    const expectedCash = shift.openingCash + cashTotal - cashExpenseTotal
    const totalRevenue = cashTotal + qrisTotal + transferTotal

    return {
      shift,
      txCount: txs.length,
      cashExpenseTotal,
      cashTotal,
      qrisTotal,
      transferTotal,
      totalRevenue,
      expectedCash,
      byCategory,
    }
  },
}
