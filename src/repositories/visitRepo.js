import { getLocalDateKey } from '../utils/formatters'
import { posRepo } from './posRepo'
import { ensureSeeded } from './seedData'
import { settingsRepo } from './settingsRepo'
import { shiftRepo } from './shiftRepo'
import { STORAGE_KEYS, generateId, readStorage, writeStorage } from './storageClient'

export const visitRepo = {
  getAll() {
    ensureSeeded()
    return readStorage(STORAGE_KEYS.VISITS, []).sort(
      (a, b) => new Date(b.visitedAt) - new Date(a.visitedAt)
    )
  },

  getTodayVisits() {
    const todayKey = getLocalDateKey(new Date().toISOString())
    return this.getAll().filter((v) => getLocalDateKey(v.visitedAt) === todayKey)
  },

  getVisitsInRange(startKey, endKey) {
    return this.getAll().filter((v) => {
      const key = getLocalDateKey(v.visitedAt)
      return key >= startKey && key <= endKey
    })
  },

  getTodayVisitorCount() {
    return this.getTodayVisits().reduce((sum, v) => sum + (v.qty || 1), 0)
  },

  getVisitorCountInRange(startKey, endKey) {
    return this.getAll()
      .filter((v) => {
        const key = getLocalDateKey(v.visitedAt)
        return key >= startKey && key <= endKey
      })
      .reduce((sum, v) => sum + (v.qty || 1), 0)
  },

  createWalkIn({ visitorName, qty = 1, paymentMethod, qrisProofWebp = null }) {
    ensureSeeded()
    const { walkinPrice } = settingsRepo.getSettings()
    const count = Math.max(1, Number(qty) || 1)
    const activeShift = shiftRepo.getActiveShift()
    const labelName = visitorName?.trim() || 'Pengunjung Harian'
    const totalAmount = count * walkinPrice

    const newVisit = {
      id: generateId(),
      visitorName: labelName,
      qty: count,
      unitPrice: walkinPrice,
      totalAmount,
      paymentMethod,
      qrisProofWebp: paymentMethod === 'QRIS' ? qrisProofWebp : null,
      visitedAt: new Date().toISOString(),
      shiftId: activeShift?.id || null,
    }

    const visits = readStorage(STORAGE_KEYS.VISITS, [])
    writeStorage(STORAGE_KEYS.VISITS, [newVisit, ...visits])

    const transaction = posRepo.recordTransaction({
      category: 'Tiket Harian',
      customerName: labelName,
      memberId: null,
      paymentMethod,
      qrisProofWebp: paymentMethod === 'QRIS' ? qrisProofWebp : null,
      items: [
        {
          name: 'Tiket Harian Gym',
          qty: count,
          price: walkinPrice,
        },
      ],
    })

    return { visit: newVisit, transaction }
  },

  attachQrisProof(visitId, qrisProofWebp) {
    ensureSeeded()
    const visits = readStorage(STORAGE_KEYS.VISITS, [])
    const next = visits.map((v) =>
      v.id === visitId ? { ...v, qrisProofWebp } : v
    )
    writeStorage(STORAGE_KEYS.VISITS, next)
  },
}
