import { uploadPaymentProofs } from '../lib/mediaClient'
import { fetchAllRows, supabase } from '../lib/supabase'
import { splitTransactionAmounts } from '../utils/bookkeeping'
import { formatStaffName, getLocalDateKey } from '../utils/formatters'

function inDateRange(iso, startKey, endKey) {
  const key = getLocalDateKey(iso)
  return key >= startKey && key <= endKey
}

export function mapTransaction(row) {
  return {
    id: row.id,
    receiptNo: row.receipt_no,
    category: row.category,
    customerName: row.customer_name,
    note: row.note || '',
    memberId: row.member_id || null,
    visitId: row.visit_id || null,
    shiftId: row.shift_id || null,
    paymentMethod: row.payment_method,
    qrisProofUrl: row.qris_proof_url || null,
    items: Array.isArray(row.items) ? row.items : [],
    discountAmount: Number(row.discount_amount) || 0,
    totalAmount: Number(row.total_amount) || 0,
    recordedBy: row.recorded_by || null,
    recordedByName: formatStaffName(row.recorded_by_name),
    deletedAt: row.deleted_at || null,
    deletedByName: formatStaffName(row.deleted_by_name),
    deleteReason: row.delete_reason || '',
    createdAt: row.created_at,
  }
}

export const posRepo = {
  async getCatalog() {
    const { data, error } = await fetchAllRows((from, to) =>
      supabase
        .from('pos_items')
        .select('id, name, category, price, is_active')
        .eq('is_active', true)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to)
    )

    if (error) throw new Error(error.message || 'Gagal memuat katalog kasir.')
    return data || []
  },

  async addCatalogItem({ name, category, price }) {
    const { data, error } = await supabase
      .from('pos_items')
      .insert({
        name: name.trim(),
        category: category.trim() || 'Minuman',
        price: Math.max(0, Math.round(Number(price) || 0)),
        is_active: true,
      })
      .select('id, name, category, price, is_active')
      .single()

    if (error) throw new Error(error.message || 'Gagal menambah menu kasir.')
    return data
  },

  async updateCatalogItem({ id, name, category, price }) {
    const { data, error } = await supabase
      .from('pos_items')
      .update({
        name: String(name || '').trim(),
        category: String(category || '').trim() || 'Minuman',
        price: Math.max(0, Math.round(Number(price) || 0)),
      })
      .eq('id', id)
      .select('id, name, category, price, is_active')
      .single()

    if (error || !data) throw new Error(error?.message || 'Gagal memperbarui item menu kasir.')
    return data
  },

  async deactivateCatalogItem(id) {
    const { error } = await supabase
      .from('pos_items')
      .update({ is_active: false })
      .eq('id', id)

    if (error) throw new Error(error.message || 'Gagal menghapus item menu kasir.')
    return true
  },

  async getTransactions() {
    const { data, error } = await fetchAllRows((from, to) =>
      supabase
        .from('transactions')
        .select(
          'id, receipt_no, category, customer_name, note, member_id, visit_id, shift_id, payment_method, qris_proof_url, items, discount_amount, total_amount, recorded_by, recorded_by_name, created_at'
        )
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to)
    )

    if (error) throw new Error(error.message || 'Gagal memuat transaksi.')
    return (data || []).map(mapTransaction)
  },

  async createPayment({
    requestId,
    customerName = '',
    note = '',
    paymentMethod,
    qrisProofWebp = null,
    ticketBreakdown = [],
    productItems = [],
    discountAmount = 0,
  }) {
    const qrisProofUrl = ['QRIS', 'Transfer'].includes(paymentMethod)
      ? await uploadPaymentProofs(qrisProofWebp)
      : null

    const cleanTickets = (ticketBreakdown || [])
      .filter((t) => Number(t.qty) > 0)
      .map((t) => ({
        categoryId: t.categoryId,
        qty: Math.max(1, Math.round(Number(t.qty) || 1)),
      }))

    const cleanProducts = (productItems || [])
      .filter((item) => Number(item.qty) > 0)
      .map((item) => ({
        id: item.id,
        qty: Math.max(1, Math.round(Number(item.qty) || 1)),
      }))

    const { data, error } = await supabase.rpc('create_payment_atomic', {
      p_request_id: requestId,
      p_customer_name: String(customerName || '').trim(),
      p_note: String(note || '').trim(),
      p_payment_method: paymentMethod,
      p_qris_proof_url: qrisProofUrl,
      p_discount: Math.max(0, Math.round(Number(discountAmount) || 0)),
      p_ticket_breakdown: cleanTickets.length > 0 ? cleanTickets : null,
      p_product_items: cleanProducts.length > 0 ? cleanProducts : null,
    })

    if (error || !data?.transaction) {
      throw new Error(error?.message || 'Gagal menyimpan pembayaran.')
    }

    return {
      transaction: mapTransaction(data.transaction),
      visit: data.visit || null,
    }
  },

  async createSale({ requestId, customerName, paymentMethod, qrisProofWebp = null, items = [], discountAmount = 0 }) {
    const qrisProofUrl = ['QRIS', 'Transfer'].includes(paymentMethod)
      ? await uploadPaymentProofs(qrisProofWebp)
      : null

    const cleanItems = (items || []).map((item) => ({
      id: item.id,
      qty: Math.max(1, Math.round(Number(item.qty) || 1)),
    }))

    const { data, error } = await supabase.rpc('create_pos_sale_atomic', {
      p_request_id: requestId,
      p_customer_name: String(customerName || '').trim() || 'Pelanggan Kasir',
      p_payment_method: paymentMethod,
      p_qris_proof_url: qrisProofUrl,
      p_items: cleanItems,
      p_discount: Math.max(0, Math.round(Number(discountAmount) || 0)),
    })

    if (error || !data) {
      throw new Error(error?.message || 'Gagal menyimpan transaksi.')
    }
    return mapTransaction(data)
  },

  async attachQrisProof(txId, qrisProofWebp) {
    const qrisProofUrl = await uploadPaymentProofs(qrisProofWebp)
    const { error } = await supabase.rpc('attach_payment_proof', {
      p_id: txId, p_is_visit: false, p_url: qrisProofUrl,
    })

    if (error) throw new Error(error.message || 'Gagal menyimpan bukti pembayaran.')
  },

  computeRevenueSummary(
    transactions = [],
    ledgerEntries = [],
    startKey,
    endKey,
    cashierExpenses = []
  ) {
    const txs = transactions.filter((tx) => inDateRange(tx.createdAt, startKey, endKey))
    const ledgerInRange = ledgerEntries.filter((e) =>
      inDateRange(e.createdAt, startKey, endKey)
    )
    const cashierExpensesInRange = cashierExpenses.filter((e) =>
      inDateRange(e.createdAt, startKey, endKey)
    )

    let manualIncome = 0
    let expense = 0
    ledgerInRange.forEach((e) => {
      if (e.type === 'income') manualIncome += e.amount
      else if (e.type === 'expense') expense += e.amount
    })
    cashierExpensesInRange.forEach((e) => {
      expense += Number(e.amount) || 0
    })

    const breakdown = {
      tiketHarian: 0,
      membership: 0,
      belanja: 0,
      manualIncome,
      expense,
      total: manualIncome,
      netProfit: manualIncome - expense,
      count: txs.length,
    }

    txs.forEach((tx) => {
      const split = splitTransactionAmounts(tx)
      breakdown.tiketHarian += split.tiketHarian
      breakdown.membership += split.membership
      breakdown.belanja += split.belanja
      breakdown.total += tx.totalAmount
    })

    breakdown.netProfit = breakdown.total - expense
    return breakdown
  },

  computeRevenueSeries(transactions = [], ledgerEntries = [], startKey, endKey, granularity = 'auto') {
    const start = new Date(`${startKey}T12:00:00Z`)
    const end = new Date(`${endKey}T12:00:00Z`)
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) return []

    const dailyTotals = new Map()
    for (const tx of transactions) {
      const k = getLocalDateKey(tx.createdAt)
      if (k >= startKey && k <= endKey) {
        dailyTotals.set(k, (dailyTotals.get(k) || 0) + (Number(tx.totalAmount) || 0))
      }
    }
    for (const e of ledgerEntries) {
      if (e.type !== 'income') continue
      const k = getLocalDateKey(e.createdAt)
      if (k >= startKey && k <= endKey) {
        dailyTotals.set(k, (dailyTotals.get(k) || 0) + (Number(e.amount) || 0))
      }
    }

    const totalDays = Math.max(1, Math.round((end - start) / (1000 * 60 * 60 * 24)) + 1)
    const mode =
      granularity && granularity !== 'auto'
        ? granularity
        : totalDays <= 31
          ? 'daily'
          : totalDays <= 180
            ? 'weekly'
            : totalDays <= 730
              ? 'monthly'
              : 'yearly'

    const sumRange = (aKey, bKey) => {
      let sum = 0
      for (const [k, val] of dailyTotals.entries()) {
        if (k >= aKey && k <= bKey) sum += val
      }
      return sum
    }

    if (mode === 'yearly') {
      const years = []
      const startYear = Number(startKey.slice(0, 4))
      const endYear = Number(endKey.slice(0, 4))
      for (let y = startYear; y <= endYear; y += 1) {
        const yStr = String(y)
        const bStart = `${yStr}-01-01` < startKey ? startKey : `${yStr}-01-01`
        const bEnd = `${yStr}-12-31` > endKey ? endKey : `${yStr}-12-31`
        years.push({
          key: yStr,
          startKey: bStart,
          endKey: bEnd,
          label: yStr,
          tooltip: `Tahun ${yStr}`,
          total: sumRange(bStart, bEnd),
        })
      }
      return years
    }

    if (mode === 'monthly') {
      const months = []
      const monthFmt = new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        month: 'short',
        year: '2-digit',
      })
      const tooltipFmt = new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        month: 'long',
        year: 'numeric',
      })
      let y = Number(startKey.slice(0, 4))
      let m = Number(startKey.slice(5, 7))
      const endY = Number(endKey.slice(0, 4))
      const endM = Number(endKey.slice(5, 7))
      while (y < endY || (y === endY && m <= endM)) {
        const mStr = String(m).padStart(2, '0')
        const lastDay = String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')
        const rawStart = `${y}-${mStr}-01`
        const rawEnd = `${y}-${mStr}-${lastDay}`
        const bStart = rawStart < startKey ? startKey : rawStart
        const bEnd = rawEnd > endKey ? endKey : rawEnd
        const dt = new Date(`${y}-${mStr}-15T12:00:00Z`)
        months.push({
          key: `${y}-${mStr}`,
          startKey: bStart,
          endKey: bEnd,
          label: monthFmt.format(dt),
          tooltip: tooltipFmt.format(dt),
          total: sumRange(bStart, bEnd),
        })
        m += 1
        if (m > 12) {
          m = 1
          y += 1
        }
      }
      return months
    }

    if (mode === 'weekly') {
      const weeks = []
      const shortFmt = new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        day: 'numeric',
        month: 'short',
      })
      const cursor = new Date(start)
      let weekNum = 1
      while (cursor <= end) {
        const bucketStart = new Date(cursor)
        const bucketEnd = new Date(cursor)
        bucketEnd.setUTCDate(bucketEnd.getUTCDate() + 6)
        if (bucketEnd > end) bucketEnd.setTime(end.getTime())

        const bStartKey = bucketStart.toISOString().slice(0, 10)
        const bEndKey = bucketEnd.toISOString().slice(0, 10)
        weeks.push({
          key: `${bStartKey}_${bEndKey}`,
          startKey: bStartKey,
          endKey: bEndKey,
          label: `Mg ${weekNum}`,
          tooltip: `${shortFmt.format(bucketStart)} – ${shortFmt.format(bucketEnd)}`,
          total: sumRange(bStartKey, bEndKey),
        })

        cursor.setUTCDate(cursor.getUTCDate() + 7)
        weekNum += 1
      }
      return weeks
    }

    const days = []
    const labelFmt = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: 'numeric',
      month: 'short',
    })
    const cursor = new Date(start)
    while (cursor <= end) {
      const key = cursor.toISOString().slice(0, 10)
      days.push({
        key,
        startKey: key,
        endKey: key,
        label: labelFmt.format(cursor),
        tooltip: labelFmt.format(cursor),
        total: dailyTotals.get(key) || 0,
      })
      cursor.setUTCDate(cursor.getUTCDate() + 1)
    }

    return days
  },
}
