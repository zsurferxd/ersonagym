import { getLocalDateKey } from '../utils/formatters'
import { ensureSeeded } from './seedData'
import { STORAGE_KEYS, generateId, readStorage, writeStorage } from './storageClient'

export const ledgerRepo = {
  getAll() {
    ensureSeeded()
    return readStorage(STORAGE_KEYS.LEDGER, []).sort(
      (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
    )
  },

  getInRange(startKey, endKey) {
    return this.getAll().filter((item) => {
      const key = getLocalDateKey(item.createdAt)
      return key >= startKey && key <= endKey
    })
  },

  getTotalsInRange(startKey, endKey) {
    const entries = this.getInRange(startKey, endKey)
    let manualIncome = 0
    let expense = 0
    entries.forEach((e) => {
      if (e.type === 'income') manualIncome += e.amount
      else if (e.type === 'expense') expense += e.amount
    })
    return { manualIncome, expense, entries }
  },

  addEntry({ type, title, category, amount, date, notes = '' }) {
    ensureSeeded()
    let createdAt = new Date().toISOString()
    if (date) {
      const now = new Date()
      const [y, m, d] = String(date).split('-').map(Number)
      if (y && m && d) {
        createdAt = new Date(
          y,
          m - 1,
          d,
          now.getHours(),
          now.getMinutes(),
          now.getSeconds()
        ).toISOString()
      }
    }

    const entry = {
      id: generateId(),
      type: type === 'expense' ? 'expense' : 'income',
      title: title.trim(),
      category: category.trim() || (type === 'expense' ? 'Operasional' : 'Lainnya'),
      amount: Math.max(0, Number(amount) || 0),
      notes: notes.trim(),
      createdAt,
    }
    const existing = readStorage(STORAGE_KEYS.LEDGER, [])
    writeStorage(STORAGE_KEYS.LEDGER, [entry, ...existing])
    return entry
  },
}
