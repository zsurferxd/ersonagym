import assert from 'node:assert/strict'
import test from 'node:test'
import { computeMembershipEndDateKey, daysRemaining, getLocalDateKey, msUntilNextWibMidnight, reportStartKey } from '../src/utils/formatters.js'

test('tengah malam dan rentang laporan mengikuti WIB', () => {
  assert.equal(getLocalDateKey('2026-12-31T16:59:59Z'), '2026-12-31')
  assert.equal(getLocalDateKey('2026-12-31T17:00:00Z'), '2027-01-01')
  assert.equal(daysRemaining('2027-01-01T16:59:59Z', '2026-12-31T17:00:00Z'), 0)
  assert.equal(reportStartKey('last7Days', '2027-01-01'), '2026-12-26')
  assert.equal(reportStartKey('monthThis', '2027-02-28'), '2027-02-01')
})

test('masa aktif mengikuti kalender WIB termasuk tahun kabisat', () => {
  assert.equal(computeMembershipEndDateKey('2028-01-31', 1), '2028-02-29')
  assert.equal(computeMembershipEndDateKey('2026-01-31', 1), '2026-02-28')
  assert.equal(computeMembershipEndDateKey('2026-12-31', 2), '2027-02-28')
})

test('auto tutup shift menunggu tengah malam WIB', () => {
  assert.equal(msUntilNextWibMidnight(Date.parse('2026-12-05T16:59:00Z')), 62000)
  assert.equal(msUntilNextWibMidnight(Date.parse('2026-12-05T17:00:00Z')), 86400000 + 2000)
})
