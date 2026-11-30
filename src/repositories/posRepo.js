import { getLocalDateKey } from '../utils/formatters'
import { ledgerRepo } from './ledgerRepo'
import { ensureSeeded } from './seedData'
import { shiftRepo } from './shiftRepo'
import { STORAGE_KEYS, generateId, readStorage, writeStorage } from './storageClient'

function createReceiptNumber() {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  const rand = String(Math.floor(100 + Math.random() * 900))
  return `INV-${y}${m}${d}-${rand}`
}

function inDateRange(iso, startKey, endKey) {
  const key = getLocalDateKey(iso)
  return key >= startKey && key <= endKey
}

export const posRepo = {
  getCatalog() {
    ensureSeeded()
    return readStorage(STORAGE_KEYS.POS_ITEMS, [])
  },

  addCatalogItem({ name, category, price }) {
    ensureSeeded()
    const existing = readStorage(STORAGE_KEYS.POS_ITEMS, [])
    const newItem = {
      id: generateId(),
      name: name.trim(),
      category: category.trim() || 'Minuman',
      price: Math.max(0, Number(price) || 0),
    }
    writeStorage(STORAGE_KEYS.POS_ITEMS, [...existing, newItem])
    return newItem
  },

  getTransactions() {
    ensureSeeded()
    return readStorage(STORAGE_KEYS.TRANSACTIONS, []).sort(
      (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
    )
  },

  recordTransaction({
    category,
    customerName,
    memberId = null,
    paymentMethod,
    qrisProofWebp = null,
    items,
  }) {
    ensureSeeded()
    const activeShift = shiftRepo.getActiveShift()
    const totalAmount = items.reduce((sum, item) => sum + item.price * item.qty, 0)

    const tx = {
      id: generateId(),
      receiptNo: createReceiptNumber(),
      category: category || 'Belanja',
      customerName: customerName || 'Pelanggan Ersona Gym',
      memberId,
      shiftId: activeShift?.id || null,
      paymentMethod,
      qrisProofWebp: paymentMethod === 'QRIS' ? qrisProofWebp : null,
      items,
      totalAmount,
      createdAt: new Date().toISOString(),
    }

    const existing = readStorage(STORAGE_KEYS.TRANSACTIONS, [])
    writeStorage(STORAGE_KEYS.TRANSACTIONS, [tx, ...existing])
    return tx
  },

  attachQrisProof(txId, qrisProofWebp) {
    ensureSeeded()
    const existing = readStorage(STORAGE_KEYS.TRANSACTIONS, [])
    const next = existing.map((tx) =>
      tx.id === txId ? { ...tx, qrisProofWebp } : tx
    )
    writeStorage(STORAGE_KEYS.TRANSACTIONS, next)
  },

  getRevenueSummary(startKey, endKey) {
    const txs = this.getTransactions().filter((tx) =>
      inDateRange(tx.createdAt, startKey, endKey)
    )
    const { manualIncome, expense } = ledgerRepo.getTotalsInRange(startKey, endKey)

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

  getRevenueSeries(startKey, endKey) {
    const txs = this.getTransactions().filter((tx) =>
      inDateRange(tx.createdAt, startKey, endKey)
    )
    const manualIncomes = ledgerRepo
      .getInRange(startKey, endKey)
      .filter((e) => e.type === 'income')

    const start = new Date(`${startKey}T00:00:00`)
    const end = new Date(`${endKey}T00:00:00`)
    const totalDays = Math.max(1, Math.round((end - start) / (1000 * 60 * 60 * 24)) + 1)

    if (totalDays > 14) {
      const weeks = []
      let cursor = new Date(start)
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
