import { formatRupiah } from './formatters'

export function normalizeTransactionsForPrint(transactions = []) {
  return transactions.map((tx) => {
    const items = Array.isArray(tx.items) ? tx.items : []
    const baseItemsSummary = items
      .map((item) => {
        const qty = Number(item.qty || 1)
        const lineTotal = Number(item.price || 0) * qty
        return lineTotal > 0
          ? `${item.name} x${qty} (${formatRupiah(lineTotal)})`
          : `${item.name} x${qty}`
      })
      .join(', ')
    const itemsSummary = tx.note
      ? baseItemsSummary
        ? `${baseItemsSummary} · Ket: ${tx.note}`
        : `Ket: ${tx.note}`
      : baseItemsSummary

    return {
      id: `tx-${tx.id}`,
      createdAt: tx.createdAt,
      receiptNo: tx.receiptNo || '-',
      customerOrTitle: tx.customerName || 'Tamu',
      category: tx.category || 'Transaksi',
      type: 'income',
      paymentMethod: tx.paymentMethod || '-',
      recordedByName: tx.recordedByName || 'Staf Costa Gym',
      itemsSummary,
      discountAmount: Number(tx.discountAmount || 0),
      amount: Number(tx.totalAmount || 0),
    }
  })
}
