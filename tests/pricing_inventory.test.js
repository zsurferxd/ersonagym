import assert from 'node:assert/strict'
import test from 'node:test'
import { computeStockReport } from '../src/utils/inventoryReport.js'
import { DEFAULT_PRICING_CONFIG, resolveDayPricing } from '../src/utils/pricing.js'

const CONFIG = {
  categories: [{ id: 'anak', name: 'Anak-anak' }],
  schedules: [
    { id: 'reguler', name: 'Senin - Sabtu', days: [1, 2, 3, 4, 5, 6], prices: { anak: 25000 } },
    { id: 'minggu', name: 'Minggu', days: [0], prices: { anak: 30000 } },
  ],
  overrides: [{ date: '2026-12-25', scheduleId: 'minggu', note: 'Libur Natal' }],
}

test('tarif mengikuti hari dan override tanggal', () => {
  assert.equal(resolveDayPricing(CONFIG, '2026-12-05').prices.anak, 25000)
  assert.equal(resolveDayPricing(CONFIG, '2026-12-06').prices.anak, 30000)
  const holiday = resolveDayPricing(CONFIG, '2026-12-25')
  assert.equal(holiday.prices.anak, 30000)
  assert.equal(holiday.override.note, 'Libur Natal')
  assert.equal(holiday.label, 'Libur Natal')
  assert.equal(resolveDayPricing(CONFIG, '2026-12-05').label, 'Senin - Sabtu')
})

test('tarif default pengunjung harian: Dewasa, GYM, Anak-anak, Anak Sekolah', () => {
  assert.deepEqual(
    DEFAULT_PRICING_CONFIG.categories.map((c) => c.name),
    ['Dewasa', 'GYM', 'Anak-anak', 'Anak Sekolah']
  )
  const weekday = resolveDayPricing(DEFAULT_PRICING_CONFIG, '2026-12-05') // Sabtu
  const sunday = resolveDayPricing(DEFAULT_PRICING_CONFIG, '2026-12-06') // Minggu
  assert.equal(weekday.prices.dewasa, 30000)
  assert.equal(weekday.prices.gym, 30000)
  assert.equal(weekday.prices.anak, 25000)
  assert.equal(weekday.prices.anak_sekolah, 20000)
  assert.equal(sunday.prices.dewasa, 40000)
  assert.equal(sunday.prices.gym, 40000)
  assert.equal(sunday.prices.anak, 30000)
  assert.equal(sunday.prices.anak_sekolah, 20000)
})

test('laporan stok menghitung saldo awal, mutasi, dan saldo akhir', () => {
  const items = [{ id: 'air', name: 'Air', unit: 'pcs', stock: 7, costPrice: 3000 }]
  const movements = [
    { itemId: 'air', type: 'in', qty: 10, createdAt: '2026-11-30T10:00:00+07:00' },
    { itemId: 'air', type: 'sale', qty: 2, createdAt: '2026-12-02T10:00:00+07:00' },
    { itemId: 'air', type: 'out', qty: 1, createdAt: '2026-12-03T10:00:00+07:00' },
    { itemId: 'air', type: 'adjustment', qty: -1, createdAt: '2026-12-04T10:00:00+07:00' },
    { itemId: 'air', type: 'in', qty: 1, createdAt: '2026-12-05T10:00:00+07:00' },
  ]
  const [row] = computeStockReport(items, movements, '2026-12-01', '2026-12-31')
  assert.equal(row.opening, 10)
  assert.equal(row.masuk, 1)
  assert.equal(row.keluar, 1)
  assert.equal(row.penjualan, 2)
  assert.equal(row.opname, -1)
  assert.equal(row.closing, 7)
})
