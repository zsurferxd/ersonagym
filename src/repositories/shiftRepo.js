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
    timeRange: row.time_range || '07:00 - 18:00',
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

export function isEarlyShiftCloseTime(now = new Date()) {
  const hours = (now.getUTCHours() + 7) % 24
  const minutes = now.getUTCMinutes()
  return hours < 17 || (hours === 17 && minutes < 30)
}

export const shiftRepo = {
  async openShift(openingCash) {
    const { data, error } = await supabase.rpc('open_cash_shift', {
      p_opening_cash: openingCash,
    })
    if (error || !data) {
      throw new Error(error?.message || 'Gagal menyiapkan shift aktif.')
    }
    return mapShift(data)
  },

  async getActiveShift() {
    const { data, error } = await supabase
      .from('shifts')
      .select('*')
      .eq('status', 'open')
      .order('opened_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (error) throw new Error(error.message || 'Gagal memeriksa shift aktif.')
    return mapShift(data)
  },

  async getClosedShifts() {
    const { data, error } = await fetchAllRows((from, to) =>
      supabase
        .from('shifts')
        .select('*')
        .eq('status', 'closed')
        .order('closed_at', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to)
    )

    if (error) {
      if (error.code === '42501') return []
      throw new Error(error.message || 'Gagal memuat riwayat shift.')
    }
    return (data || []).map(mapShift)
  },

  computeShiftSummary(shift, transactions = []) {
    if (!shift) return null
    const txs = transactions.filter((tx) => tx.shiftId === shift.id)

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

    const expectedCash = shift.openingCash + cashTotal
    const totalRevenue = cashTotal + qrisTotal + transferTotal

    return {
      shift,
      txCount: txs.length,
      cashTotal,
      qrisTotal,
      transferTotal,
      totalRevenue,
      expectedCash,
      byCategory,
    }
  },

  async closeStaleShifts() {
    const { data, error } = await supabase.rpc('close_stale_shifts')
    if (error) throw new Error(error.message || 'Gagal menutup shift otomatis.')
    return Number(data) || 0
  },

  async closeActiveShift({ shiftId, actualCash, notes = '' }) {
    const actual = Math.max(0, Math.round(Number(actualCash) || 0))
    const { data, error } = await supabase.rpc('close_active_shift', {
      p_shift_id: shiftId,
      p_actual_cash: actual,
      p_notes: String(notes || '').trim(),
    })

    if (error || !data) {
      throw new Error(error?.message || 'Gagal menutup shift.')
    }
    return mapShift(data)
  },
}
