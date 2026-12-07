import test from 'node:test'
import assert from 'node:assert/strict'
import { buildDailyBookkeeping } from '../src/utils/bookkeeping.js'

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
  assert.equal(days[0].dateKey, '2026-12-07')
  assert.equal(days[0].transactionCount, 2)
  assert.equal(days[0].newMemberCount, 1) // legacy migration excluded
  assert.equal(days[0].totalIncome, 200000)
  assert.equal(days[0].totalExpense, 60000)
  assert.equal(days[0].netBalance, 140000)
  assert.equal(days[1].dateKey, '2026-12-06')
  assert.equal(days[1].hasActivity, false)
  assert.equal(totals.activeDays, 1)
  assert.equal(totals.netBalance, 140000)
})
