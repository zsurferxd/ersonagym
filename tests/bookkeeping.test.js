import test from 'node:test'
import assert from 'node:assert/strict'
import { buildDailyBookkeeping, splitTransactionAmounts } from '../src/utils/bookkeeping.js'

test('transaksi gabungan Tiket & Belanja membagi pendapatan tiket dan belanja proporsional setelah diskon total', () => {
  const split = splitTransactionAmounts({
    category: 'Tiket & Belanja',
    totalAmount: 35000, // gross 40000 - diskon 5000
    items: [
      { name: 'Dewasa', qty: 1, price: 30000, itemType: 'ticket' },
      { name: 'Es Krim', qty: 1, price: 10000, itemType: 'product' },
    ],
  })
  assert.equal(split.tiketHarian + split.belanja, 35000)
  assert.equal(split.tiketHarian, 26250)
  assert.equal(split.belanja, 8750)
})

test('pembukuan harian mengelompokkan transaksi, member baru, pendapatan, dan pengeluaran per hari WIB', () => {
  const { days, totals } = buildDailyBookkeeping({
    startKey: '2026-12-06',
    endKey: '2026-12-07',
    transactions: [
      {
        id: 't1',
        receiptNo: 'INV-1',
        category: 'Belanja',
        customerName: 'Andi',
        paymentMethod: 'Tunai',
        totalAmount: 25000,
        items: [{ name: 'Air Mineral', qty: 2, price: 5000 }, { name: 'Whey', qty: 1, price: 15000 }],
        createdAt: '2026-12-07T03:00:00Z', // 10:00 WIB on Dec 7
      },
      {
        id: 't2',
        receiptNo: 'INV-2',
        category: 'Membership',
        customerName: 'Budi',
        paymentMethod: 'QRIS',
        totalAmount: 175000,
        items: [{ name: 'Membership Baru (1 Bulan)', qty: 1, price: 175000 }],
        createdAt: '2026-12-06T18:00:00Z', // 01:00 WIB on Dec 7!
      },
    ],
    members: [
      {
        id: 'm1',
        memberCode: 'CG-001',
        name: 'Budi',
        createdAt: '2026-12-06T18:00:00Z', // Dec 7 WIB
        membershipHistory: [{ note: 'Membership Baru' }],
      },
      {
        id: 'm-legacy',
        memberCode: 'CG-000',
        name: 'Migrasi',
        createdAt: '2026-12-07T04:00:00Z',
        membershipHistory: [{ note: 'Member lama (migrasi sistem)' }],
      },
    ],
    ledgerEntries: [
      {
        id: 'l1',
        type: 'expense',
        title: 'Listrik',
        category: 'Operasional',
        paymentMethod: 'Transfer',
        amount: 50000,
        createdAt: '2026-12-07T05:00:00Z',
      },
    ],
    cashierExpenses: [
      {
        id: 'c1',
        title: 'Es Batu',
        paymentMethod: 'Tunai',
        amount: 10000,
        createdAt: '2026-12-07T06:00:00Z',
      },
    ],
  })

  assert.equal(days.length, 2)
  assert.equal(days[0].dateKey, '2026-12-06')
  assert.equal(days[0].hasActivity, false)
  assert.equal(days[1].dateKey, '2026-12-07')
  assert.equal(days[1].transactionCount, 2)
  assert.equal(days[1].newMemberCount, 1) // legacy migration excluded
  assert.equal(days[1].totalIncome, 200000)
  assert.equal(days[1].totalExpense, 60000)
  assert.equal(days[1].netBalance, 140000)
  assert.equal(days[1].runningBalance, 140000)
  assert.equal(totals.activeDays, 1)
  assert.equal(totals.netBalance, 140000)
})

test('total saldo pembukuan terakumulasi harian dan reset otomatis setiap ganti bulan', () => {
  const { days } = buildDailyBookkeeping({
    startKey: '2026-12-30',
    endKey: '2027-01-01',
    transactions: [
      {
        id: 't1',
        receiptNo: 'INV-1',
        category: 'Belanja',
        customerName: 'A',
        paymentMethod: 'Tunai',
        totalAmount: 100000,
        items: [],
        createdAt: '2026-12-30T03:00:00Z', // 30 Des WIB
      },
      {
        id: 't2',
        receiptNo: 'INV-2',
        category: 'Belanja',
        customerName: 'B',
        paymentMethod: 'Tunai',
        totalAmount: 200000,
        items: [],
        createdAt: '2026-12-31T03:00:00Z', // 31 Des WIB
      },
      {
        id: 't3',
        receiptNo: 'INV-3',
        category: 'Belanja',
        customerName: 'C',
        paymentMethod: 'Tunai',
        totalAmount: 50000,
        items: [],
        createdAt: '2027-01-01T03:00:00Z', // 1 Jan WIB
      },
    ],
    ledgerEntries: [
      {
        id: 'e1',
        type: 'expense',
        title: 'Air',
        category: 'Operasional',
        paymentMethod: 'Tunai',
        amount: 50000,
        createdAt: '2026-12-31T04:00:00Z', // 31 Des WIB
      },
    ],
  })

  assert.equal(days.length, 3)
  assert.equal(days[0].dateKey, '2026-12-30')
  assert.equal(days[0].runningBalance, 100000)
  assert.equal(days[1].dateKey, '2026-12-31')
  assert.equal(days[1].runningBalance, 250000) // 100k + (200k - 50k)
  assert.equal(days[2].dateKey, '2027-01-01')
  assert.equal(days[2].runningBalance, 50000) // reset di bulan baru
})
