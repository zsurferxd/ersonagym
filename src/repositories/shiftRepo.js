import { ensureSeeded } from './seedData'
import { STORAGE_KEYS, generateId, readStorage, writeStorage } from './storageClient'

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

export const shiftRepo = {
  getAll() {
    ensureSeeded()
    return readStorage(STORAGE_KEYS.SHIFTS, []).sort(
      (a, b) => new Date(b.openedAt) - new Date(a.openedAt)
    )
  },

  getActiveShift() {
    return this.getAll().find((s) => s.status === 'open') || null
  },

  getClosedShifts() {
    return this.getAll().filter((s) => s.status === 'closed')
  },

  getShiftSummary(shiftId) {
    ensureSeeded()
    const shift = this.getAll().find((s) => s.id === shiftId)
    if (!shift) return null

    const txs = readStorage(STORAGE_KEYS.TRANSACTIONS, []).filter(
      (tx) => tx.shiftId === shiftId
    )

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

  openShift({ cashierName, shiftLabel, timeRange, openingCash }) {
    ensureSeeded()
    const current = this.getActiveShift()
    if (current) {
      throw new Error(`Shift ${current.cashierName} masih aktif.`)
    }

    const newShift = {
      id: generateId(),
      cashierName: cashierName.trim() || 'Kasir',
      shiftLabel: shiftLabel || 'Shift Pagi',
      timeRange: timeRange || '08:00 - 17:00',
      openedAt: new Date().toISOString(),
      closedAt: null,
      openingCash: Math.max(0, Number(openingCash) || 0),
      cashTotal: 0,
      qrisTotal: 0,
      transferTotal: 0,
      expectedCash: Math.max(0, Number(openingCash) || 0),
      actualCash: null,
      variance: null,
      notes: '',
      status: 'open',
    }

    const shifts = readStorage(STORAGE_KEYS.SHIFTS, [])
    writeStorage(STORAGE_KEYS.SHIFTS, [newShift, ...shifts])
    return newShift
  },

  closeActiveShift({ actualCash, notes }) {
    ensureSeeded()
    const active = this.getActiveShift()
    if (!active) throw new Error('Tidak ada shift aktif.')

    const summary = this.getShiftSummary(active.id)
    const actual = Math.max(0, Number(actualCash) || 0)
    const variance = actual - summary.expectedCash

    const closedShift = {
      ...active,
      closedAt: new Date().toISOString(),
      cashTotal: summary.cashTotal,
      qrisTotal: summary.qrisTotal,
      transferTotal: summary.transferTotal,
      expectedCash: summary.expectedCash,
      actualCash: actual,
      variance,
      notes: String(notes || '').trim(),
      status: 'closed',
    }

    const shifts = readStorage(STORAGE_KEYS.SHIFTS, [])
    const next = shifts.map((s) => (s.id === active.id ? closedShift : s))
    writeStorage(STORAGE_KEYS.SHIFTS, next)
    return closedShift
  },

  /**
   * Auto-closes Shift Pagi at 17:00 and transitions to Shift Malam (17:00 - 23:00),
   * and auto-closes Shift Malam at 23:00.
   */
  syncAutoShifts(now = new Date()) {
    ensureSeeded()
    const active = this.getActiveShift()
    if (!active) return null

    const openedDate = new Date(active.openedAt)
    const isSameDay =
      openedDate.getFullYear() === now.getFullYear() &&
      openedDate.getMonth() === now.getMonth() &&
      openedDate.getDate() === now.getDate()
    const currentHour = now.getHours()

    const closeShiftAt = (shiftObj, closeHour, noteText) => {
      const summary = this.getShiftSummary(shiftObj.id)
      const closeDate = new Date(shiftObj.openedAt)
      closeDate.setHours(closeHour, 0, 0, 0)
      const closed = {
        ...shiftObj,
        closedAt: closeDate.toISOString(),
        cashTotal: summary.cashTotal,
        qrisTotal: summary.qrisTotal,
        transferTotal: summary.transferTotal,
        expectedCash: summary.expectedCash,
        actualCash: summary.expectedCash,
        variance: 0,
        notes: noteText,
        status: 'closed',
      }
      const all = readStorage(STORAGE_KEYS.SHIFTS, [])
      writeStorage(
        STORAGE_KEYS.SHIFTS,
        all.map((s) => (s.id === shiftObj.id ? closed : s))
      )
      return closed
    }

    // Past-day unclosed shift: close cleanly
    if (!isSameDay) {
      const isNight = active.shiftLabel?.toLowerCase().includes('malam')
      closeShiftAt(
        active,
        isNight ? 23 : 17,
        isNight ? 'Tutup otomatis sistem pada 23:00' : 'Tutup otomatis sistem pada 17:00'
      )
      return this.getActiveShift()
    }

    const isMorning = active.shiftLabel?.toLowerCase().includes('pagi')
    const isNight = active.shiftLabel?.toLowerCase().includes('malam')

    // At 17:00+, close Shift Pagi and open Shift Malam (17:00 - 23:00)
    if (isMorning && currentHour >= 17) {
      closeShiftAt(active, 17, 'Tutup otomatis sistem pada 17:00')
      if (currentHour < 23) {
        const nightStart = new Date(now)
        nightStart.setHours(17, 0, 0, 0)
        const nightShift = {
          id: generateId(),
          cashierName: active.cashierName,
          shiftLabel: 'Shift Malam',
          timeRange: '17:00 - 23:00',
          openedAt: nightStart.toISOString(),
          closedAt: null,
          openingCash: active.openingCash,
          cashTotal: 0,
          qrisTotal: 0,
          transferTotal: 0,
          expectedCash: active.openingCash,
          actualCash: null,
          variance: null,
          notes: '',
          status: 'open',
        }
        const shifts = readStorage(STORAGE_KEYS.SHIFTS, [])
        writeStorage(STORAGE_KEYS.SHIFTS, [nightShift, ...shifts])
        return nightShift
      }
      return null
    }

    // At 23:00+, close Shift Malam
    if (isNight && currentHour >= 23) {
      closeShiftAt(active, 23, 'Tutup otomatis sistem pada 23:00')
      return null
    }

    return active
  },
}
