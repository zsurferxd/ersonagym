import { uploadWebpToR2 } from '../lib/mediaClient'
import { supabase } from '../lib/supabase'
import { formatStaffName, getLocalDateKey } from '../utils/formatters'
import { shiftRepo } from './shiftRepo'

function createReceiptNumber() {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  const buf = new Uint8Array(3)
  crypto.getRandomValues(buf)
  const suffix = Array.from(buf)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()
  return `INV-${y}${m}${d}-${suffix}`
}

function inDateRange(iso, startKey, endKey) {
  const key = getLocalDateKey(iso)
  return key >= startKey && key <= endKey
}

function mapTransaction(row) {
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
    const { data, error } = await supabase
      .from('pos_items')
      .select('id, name, category, price, is_active')
      .eq('is_active', true)
      .order('created_at', { ascending: true })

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

  async getTransactions() {
    const { data, error } = await supabase
      .from('transactions')
      .select(
        'id, receipt_no, category, customer_name, member_id, visit_id, shift_id, payment_method, qris_proof_url, items, total_amount, recorded_by, recorded_by_name, created_at'
      )
      .is('deleted_at', null)
      .order('created_at', { ascending: false })

    if (error) throw new Error(error.message || 'Gagal memuat transaksi.')
    return (data || []).map(mapTransaction)
  },

  async getDeletedTransactions() {
    const { data, error } = await supabase
      .from('transactions')
      .select(
        'id, receipt_no, category, customer_name, member_id, visit_id, shift_id, payment_method, qris_proof_url, items, total_amount, recorded_by, recorded_by_name, deleted_at, deleted_by_name, delete_reason, created_at'
      )
      .not('deleted_at', 'is', null)
      .order('deleted_at', { ascending: false })

    if (error) throw new Error(error.message || 'Gagal memuat transaksi di tong sampah.')
    return (data || []).map(mapTransaction)
  },

  async recordTransaction({
    category,
    customerName,
    memberId = null,
    visitId = null,
    paymentMethod,
    qrisProofWebp = null,
    qrisProofUrl = null,
    items = [],
  }) {
    const [activeShift, uploadedProofUrl, authData] = await Promise.all([
      shiftRepo.getActiveShift(),
      qrisProofUrl !== null
        ? Promise.resolve(qrisProofUrl)
        : paymentMethod === 'QRIS' && qrisProofWebp
          ? uploadWebpToR2(qrisProofWebp, 'qris')
          : Promise.resolve(null),
      supabase.auth.getUser(),
    ])

    const totalAmount = items.reduce((sum, item) => sum + item.price * item.qty, 0)

    const { data, error } = await supabase
      .from('transactions')
      .insert({
        receipt_no: createReceiptNumber(),
        category: category || 'Belanja',
        customer_name: customerName || 'Pelanggan Costa Gym',
        member_id: memberId,
        visit_id: visitId,
        shift_id: activeShift?.id || null,
        payment_method: paymentMethod,
        qris_proof_url: paymentMethod === 'QRIS' ? uploadedProofUrl : null,
        items,
        total_amount: Math.max(0, Math.round(totalAmount)),
        recorded_by: authData?.data?.user?.id || null,
      })
      .select(
        'id, receipt_no, category, customer_name, member_id, visit_id, shift_id, payment_method, qris_proof_url, items, total_amount, recorded_by, recorded_by_name, created_at'
      )
      .single()

    if (error || !data) {
      throw new Error(error?.message || 'Gagal menyimpan transaksi.')
    }
    return mapTransaction(data)
  },

  async attachQrisProof(txId, qrisProofWebp) {
    const qrisProofUrl = qrisProofWebp ? await uploadWebpToR2(qrisProofWebp, 'qris') : null
    const { data, error } = await supabase
      .from('transactions')
      .update({ qris_proof_url: qrisProofUrl })
      .eq('id', txId)
      .select(
        'id, receipt_no, category, customer_name, member_id, visit_id, shift_id, payment_method, qris_proof_url, items, total_amount, recorded_by, recorded_by_name, created_at'
      )
      .single()

    if (error) throw new Error(error.message || 'Gagal menyimpan bukti QRIS.')
    return mapTransaction(data)
  },

  async deleteTransaction(txId, reason = '') {
    const { error } = await supabase.rpc('owner_soft_delete_item', {
      p_target_type: 'transaction',
      p_target_id: txId,
      p_reason: String(reason || '').trim(),
    })
    if (error) throw new Error(error.message || 'Gagal memindahkan transaksi ke tong sampah.')
    return true
  },

  computeRevenueSummary(transactions = [], ledgerEntries = [], startKey, endKey) {
    const txs = transactions.filter((tx) => inDateRange(tx.createdAt, startKey, endKey))
    const ledgerInRange = ledgerEntries.filter((e) =>
      inDateRange(e.createdAt, startKey, endKey)
    )

    let manualIncome = 0
    let expense = 0
    ledgerInRange.forEach((e) => {
      if (e.type === 'income') manualIncome += e.amount
      else if (e.type === 'expense') expense += e.amount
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

    const start = new Date(`${startKey}T00:00:00`)
    const end = new Date(`${endKey}T00:00:00`)
    const totalDays = Math.max(1, Math.round((end - start) / (1000 * 60 * 60 * 24)) + 1)

    if (totalDays > 14) {
      const weeks = []
      const cursor = new Date(start)
      let weekNum = 1
      while (cursor <= end) {
        const bucketStart = new Date(cursor)
        const bucketEnd = new Date(cursor)
        bucketEnd.setDate(bucketEnd.getDate() + 6)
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
          tooltip: `${bucketStart.getDate()}-${bucketEnd.getDate()}`,
          total: txTotal + manualTotal,
        })

        cursor.setDate(cursor.getDate() + 7)
        weekNum += 1
      }
      return weeks
    }

    const days = []
    const labelFmt = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short' })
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
      cursor.setDate(cursor.getDate() + 1)
    }

    return days
  },
}
