import { uploadPaymentProofs } from '../lib/mediaClient'
import { fetchAllRows, supabase } from '../lib/supabase'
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
          'id, receipt_no, category, customer_name, member_id, visit_id, shift_id, payment_method, qris_proof_url, items, discount_amount, total_amount, recorded_by, recorded_by_name, created_at'
        )
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to)
    )

    if (error) throw new Error(error.message || 'Gagal memuat transaksi.')
    return (data || []).map(mapTransaction)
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
      if (tx.category === 'Tiket Harian') breakdown.tiketHarian += tx.totalAmount
      else if (tx.category === 'Membership') breakdown.membership += tx.totalAmount
      else breakdown.belanja += tx.totalAmount
      breakdown.total += tx.totalAmount
    })

    breakdown.netProfit = breakdown.total - expense
    return breakdown
  },

  computeRevenueSeries(transactions = [], ledgerEntries = [], startKey, endKey) {
    const txs = transactions.filter((tx) => inDateRange(tx.createdAt, startKey, endKey))
    const manualIncomes = ledgerEntries.filter(
      (e) => e.type === 'income' && inDateRange(e.createdAt, startKey, endKey)
    )

    const start = new Date(startKey)
    const end = new Date(endKey)
    const totalDays = Math.max(1, Math.round((end - start) / (1000 * 60 * 60 * 24)) + 1)

    if (totalDays > 14) {
      const weeks = []
      const cursor = new Date(start)
      let weekNum = 1
      while (cursor <= end) {
        const bucketStart = new Date(cursor)
        const bucketEnd = new Date(cursor)
        bucketEnd.setUTCDate(bucketEnd.getUTCDate() + 6)
        if (bucketEnd > end) bucketEnd.setTime(end.getTime())

        const bStartKey = getLocalDateKey(bucketStart.toISOString())
        const bEndKey = getLocalDateKey(bucketEnd.toISOString())
        const txTotal = txs
          .filter((tx) => inDateRange(tx.createdAt, bStartKey, bEndKey))
          .reduce((sum, tx) => sum + tx.totalAmount, 0)
        const manualTotal = manualIncomes
          .filter((e) => inDateRange(e.createdAt, bStartKey, bEndKey))
          .reduce((sum, e) => sum + e.amount, 0)

        weeks.push({
          key: `${bStartKey}_${bEndKey}`,
          label: `Mg ${weekNum}`,
          tooltip: `${bucketStart.getUTCDate()}-${bucketEnd.getUTCDate()}`,
          total: txTotal + manualTotal,
        })

        cursor.setUTCDate(cursor.getUTCDate() + 7)
        weekNum += 1
      }
      return weeks
    }

    const days = []
    const labelFmt = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short' })
    const cursor = new Date(start)
    while (cursor <= end) {
      const key = getLocalDateKey(cursor.toISOString())
      const txTotal = txs
        .filter((tx) => getLocalDateKey(tx.createdAt) === key)
        .reduce((sum, tx) => sum + tx.totalAmount, 0)
      const manualTotal = manualIncomes
        .filter((e) => getLocalDateKey(e.createdAt) === key)
        .reduce((sum, e) => sum + e.amount, 0)

      days.push({
        key,
        label: labelFmt.format(cursor),
        tooltip: labelFmt.format(cursor),
        total: txTotal + manualTotal,
      })
      cursor.setUTCDate(cursor.getUTCDate() + 1)
    }

    return days
  },
}
