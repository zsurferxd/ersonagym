import { getLocalDateKey } from './formatters.js'

export function splitTransactionAmounts(tx) {
  const amt = Number(tx?.totalAmount) || 0
  if (tx?.category === 'Tiket Harian') {
    return { tiketHarian: amt, belanja: 0, membership: 0 }
  }
  if (tx?.category === 'Membership') {
    return { tiketHarian: 0, belanja: 0, membership: amt }
  }
  if (tx?.category === 'Tiket & Belanja') {
    const items = Array.isArray(tx.items) ? tx.items : []
    let ticketGross = 0
    let productGross = 0
    for (const item of items) {
      const lineTotal = (Number(item?.price) || 0) * (Number(item?.qty) || 1)
      if (item?.itemType === 'ticket') ticketGross += lineTotal
      else productGross += lineTotal
    }
    const grossSum = ticketGross + productGross
    if (grossSum <= 0) return { tiketHarian: amt, belanja: 0, membership: 0 }
    const tiketShare = Math.round((amt * ticketGross) / grossSum)
    return {
      tiketHarian: tiketShare,
      belanja: amt - tiketShare,
      membership: 0,
    }
  }
  return { tiketHarian: 0, belanja: amt, membership: 0 }
}

function listDateKeysDesc(startKey, endKey) {
  if (!startKey || !endKey || startKey > endKey) return []
  const keys = []
  const cursor = new Date(`${endKey}T00:00:00Z`)
  const start = new Date(`${startKey}T00:00:00Z`)
  let guard = 0
  while (cursor >= start && guard < 370) {
    keys.push(cursor.toISOString().slice(0, 10))
    cursor.setUTCDate(cursor.getUTCDate() - 1)
    guard += 1
  }
  return keys
}

export function buildDailyBookkeeping({
  startKey,
  endKey,
  transactions = [],
  members = [],
  visits = [],
  ledgerEntries = [],
  cashierExpenses = [],
}) {
  const dateKeys = listDateKeysDesc(startKey, endKey)
  const dayMap = new Map()

  const ensureDay = (dateKey) => {
    if (!dayMap.has(dateKey)) {
      dayMap.set(dateKey, {
        dateKey,
        transactions: [],
        newMembers: [],
        manualIncomes: [],
        expenses: [],
        transactionCount: 0,
        newMemberCount: 0,
        renewCount: 0,
        visitorPeopleCount: 0,
        incomeFromTx: 0,
        manualIncomeTotal: 0,
        totalIncome: 0,
        totalExpense: 0,
        netBalance: 0,
        byCategory: {
          tiketHarian: 0,
          membership: 0,
          belanja: 0,
        },
        byMethod: {
          Tunai: 0,
          QRIS: 0,
          Transfer: 0,
        },
      })
    }
    return dayMap.get(dateKey)
  }

  dateKeys.forEach((k) => ensureDay(k))

  for (const tx of transactions) {
    const k = getLocalDateKey(tx.createdAt)
    if (!k || k < startKey || k > endKey) continue
    const day = ensureDay(k)
    const amt = Number(tx.totalAmount) || 0
    day.transactions.push(tx)
    day.transactionCount += 1
    day.incomeFromTx += amt
    const split = splitTransactionAmounts(tx)
    day.byCategory.tiketHarian += split.tiketHarian
    day.byCategory.membership += split.membership
    day.byCategory.belanja += split.belanja
    if (tx.category === 'Membership') {
      const firstItem = String(tx.items?.[0]?.name || '').toLowerCase()
      if (firstItem.includes('perpanjang')) day.renewCount += 1
    }
    if (tx.paymentMethod === 'Tunai') day.byMethod.Tunai += amt
    else if (tx.paymentMethod === 'QRIS') day.byMethod.QRIS += amt
    else if (tx.paymentMethod === 'Transfer') day.byMethod.Transfer += amt
  }

  for (const v of visits) {
    const k = getLocalDateKey(v.visitedAt || v.createdAt)
    if (!k || k < startKey || k > endKey) continue
    const day = ensureDay(k)
    day.visitorPeopleCount += Number(v.qty) || 1
  }

  for (const m of members) {
    const isLegacy = m.membershipHistory?.[0]?.note === 'Member lama (migrasi sistem)'
    if (isLegacy) continue
    const k = getLocalDateKey(m.createdAt)
    if (!k || k < startKey || k > endKey) continue
    const day = ensureDay(k)
    day.newMembers.push(m)
    day.newMemberCount += 1
  }

  for (const entry of ledgerEntries) {
    const k = getLocalDateKey(entry.createdAt)
    if (!k || k < startKey || k > endKey) continue
    const day = ensureDay(k)
    const amt = Number(entry.amount) || 0
    if (entry.type === 'income') {
      day.manualIncomes.push({
        id: entry.id,
        createdAt: entry.createdAt,
        title: entry.title,
        category: entry.category || 'Lainnya',
        paymentMethod: entry.paymentMethod || 'Tunai',
        amount: amt,
        recordedByName: entry.recordedByName || '',
      })
      day.manualIncomeTotal += amt
    } else {
      day.expenses.push({
        id: `ledger-${entry.id}`,
        source: 'Buku Kas',
        createdAt: entry.createdAt,
        title: entry.title,
        category: entry.category || 'Operasional',
        paymentMethod: entry.paymentMethod || 'Tunai',
        amount: amt,
        receiptUrl: entry.receiptUrl || null,
        recordedByName: entry.recordedByName || '',
      })
      day.totalExpense += amt
    }
  }

  for (const exp of cashierExpenses) {
    const k = getLocalDateKey(exp.createdAt)
    if (!k || k < startKey || k > endKey) continue
    const day = ensureDay(k)
    const amt = Number(exp.amount) || 0
    day.expenses.push({
      id: `cashier-${exp.id}`,
      source: 'Pengeluaran Kasir',
      createdAt: exp.createdAt,
      title: exp.title,
      category: exp.notes || 'Kasir',
      paymentMethod: exp.paymentMethod || 'Tunai',
      amount: amt,
      receiptUrl: null,
      recordedByName: exp.recordedByName || '',
    })
    day.totalExpense += amt
  }

  let currentMonthKey = ''
  let runningMonthBalance = 0

  const days = Array.from(dayMap.values())
    .sort((a, b) => (a.dateKey < b.dateKey ? -1 : a.dateKey > b.dateKey ? 1 : 0))
    .map((day) => {
      day.transactions.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      day.newMembers.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      day.manualIncomes.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      day.expenses.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      day.totalIncome = day.incomeFromTx + day.manualIncomeTotal
      day.netBalance = day.totalIncome - day.totalExpense

      const monthKey = day.dateKey.slice(0, 7)
      if (monthKey !== currentMonthKey) {
        currentMonthKey = monthKey
        runningMonthBalance = 0
      }
      runningMonthBalance += day.netBalance
      day.runningBalance = runningMonthBalance

      day.hasActivity =
        day.transactionCount > 0 ||
        day.newMemberCount > 0 ||
        day.manualIncomes.length > 0 ||
        day.expenses.length > 0
      return day
    })

  const totals = days.reduce(
    (acc, day) => {
      acc.activeDays += day.hasActivity ? 1 : 0
      acc.transactionCount += day.transactionCount
      acc.newMemberCount += day.newMemberCount
      acc.renewCount += day.renewCount
      acc.visitorPeopleCount += day.visitorPeopleCount
      acc.totalIncome += day.totalIncome
      acc.totalExpense += day.totalExpense
      acc.netBalance += day.netBalance
      return acc
    },
    {
      activeDays: 0,
      transactionCount: 0,
      newMemberCount: 0,
      renewCount: 0,
      visitorPeopleCount: 0,
      totalIncome: 0,
      totalExpense: 0,
      netBalance: 0,
    }
  )

  return { days, totals }
}
