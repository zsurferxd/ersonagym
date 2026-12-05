import { getLocalDateKey } from './formatters.js'

function signedStockDelta(movement) {
  if (movement.type === 'in') return movement.qty
  if (movement.type === 'out' || movement.type === 'sale') return -movement.qty
  return movement.qty // adjustment is already a signed delta
}

/**
 * Per-item stock report: opening balance before the range, then in/out/sale
 * and opname adjustments inside it, ending at the current stock.
 */
export function computeStockReport(items = [], movements = [], startKey, endKey) {
  return items.map((item) => {
    let opening = 0
    let masuk = 0
    let keluar = 0
    let penjualan = 0
    let opname = 0

    movements.forEach((m) => {
      if (m.itemId !== item.id) return
      const key = getLocalDateKey(m.createdAt)
      if (key < startKey) {
        opening += signedStockDelta(m)
        return
      }
      if (key > endKey) return
      if (m.type === 'in') masuk += m.qty
      else if (m.type === 'out') keluar += m.qty
      else if (m.type === 'sale') penjualan += m.qty
      else if (m.saleReversal) penjualan -= m.qty
      else opname += m.qty
    })

    return {
      ...item,
      opening,
      masuk,
      keluar,
      penjualan,
      opname,
      closing: opening + masuk - keluar - penjualan + opname,
    }
  })
}
