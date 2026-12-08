import assert from 'node:assert/strict'
import test from 'node:test'
import { buildWhatsAppUrl, computeMembershipEndDateKey, daysRemaining, getLocalDateKey, getMemberStatus, isWithinDirectDeleteWindow, reportStartKey } from '../src/utils/formatters.js'

test('nomor WhatsApp Indonesia dan luar negeri diarahkan dengan benar', () => {
  const message = 'halo'
  assert.equal(buildWhatsAppUrl('0812-3456-7890', message), 'https://wa.me/6281234567890?text=halo')
  assert.equal(buildWhatsAppUrl('+62 812 3456 7890', message), 'https://wa.me/6281234567890?text=halo')
  assert.equal(buildWhatsAppUrl('8123456789', message), 'https://wa.me/628123456789?text=halo')
  assert.equal(buildWhatsAppUrl('+1 415 555 2671', message), 'https://wa.me/14155552671?text=halo')
  assert.equal(buildWhatsAppUrl('+60 12-345 6789', message), 'https://wa.me/60123456789?text=halo')
  assert.equal(buildWhatsAppUrl('123', message), '')
})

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

test('status berubah pada tanggal mulai WIB', () => {
  assert.equal(getMemberStatus('2027-01-01', '2026-12-06', '2026-12-05T16:59:59Z'), 'belum_aktif')
  assert.equal(getMemberStatus('2027-01-01', '2026-12-06', '2026-12-05T17:00:00Z'), 'aktif')
})

test('batas hapus langsung mentoleransi selisih jam client vs server beberapa detik', () => {
  const slightlyAheadIso = new Date(Date.now() + 5000).toISOString()
  const tenMinutesAgoIso = new Date(Date.now() - 10 * 60 * 1000).toISOString()
  const nineHoursAgoIso = new Date(Date.now() - 9 * 60 * 60 * 1000).toISOString()
  assert.equal(isWithinDirectDeleteWindow(slightlyAheadIso, 8), true)
  assert.equal(isWithinDirectDeleteWindow(tenMinutesAgoIso, 8), true)
  assert.equal(isWithinDirectDeleteWindow(nineHoursAgoIso, 8), false)
})
