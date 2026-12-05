const rupiahFormatter = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 0,
})

const dateFormatter = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
})

const dateTimeFormatter = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

const timeFormatter = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  hour: '2-digit',
  minute: '2-digit',
})

export function formatRupiah(amount) {
  return rupiahFormatter.format(Number(amount) || 0)
}

export function formatDate(iso) {
  if (!iso) return '-'
  return dateFormatter.format(new Date(iso))
}

export function formatDateTime(iso) {
  if (!iso) return '-'
  return dateTimeFormatter.format(new Date(iso))
}

export function formatTime(iso) {
  if (!iso) return '-'
  return timeFormatter.format(new Date(iso))
}

export function daysRemaining(endDateIso, now = new Date()) {
  return (Date.parse(getLocalDateKey(endDateIso)) - Date.parse(getLocalDateKey(now))) / 86400000
}

export function getMemberStatus(endDateIso) {
  const days = daysRemaining(endDateIso)
  if (days < 0) return 'expired'
  if (days <= 7) return 'hampir_habis'
  return 'aktif'
}

export function getLocalDateKey(iso) {
  return new Date(new Date(iso).getTime() + 7 * 3600000).toISOString().slice(0, 10)
}

export function reportStartKey(preset, today) {
  if (preset === 'last7Days') return new Date(Date.parse(today) - 6 * 86400000).toISOString().slice(0, 10)
  if (preset === 'monthThis') return `${today.slice(0, 7)}-01`
  return today
}

/** Milliseconds until 00:00 WIB (plus 2s) so the shift can auto-close. */
export function msUntilNextWibMidnight(now = Date.now()) {
  const wib = now + 7 * 3600000
  const dayMs = 86400000
  return Math.floor(wib / dayMs) * dayMs + dayMs - wib + 2000
}

/**
 * Adds calendar months while clamping day-of-month to the target month's length
 * (e.g., Jan 31 + 1 month -> Feb 28/29 instead of overflowing into March).
 */
export function addCalendarMonths(dateInput, months = 1) {
  const target = new Date(new Date(dateInput).getTime() + 7 * 3600000)
  const count = Math.trunc(Number(months) || 0)
  const targetDay = target.getUTCDate()
  target.setUTCMonth(target.getUTCMonth() + count, 1)
  const maxDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(targetDay, maxDay))
  return new Date(target.getTime() - 7 * 3600000)
}

/**
 * Computes YYYY-MM-DD end date key from a YYYY-MM-DD start date and month duration.
 */
export function computeMembershipEndDateKey(startDateStr, months = 1) {
  if (!startDateStr) return ''
  const [y, m, d] = String(startDateStr).split('-').map(Number)
  if (!y || !m || !d) return ''
  const count = Math.max(1, Math.round(Number(months) || 1))
  const dt = addCalendarMonths(`${startDateStr}T00:00:00+07:00`, count)
  return getLocalDateKey(dt.toISOString())
}

export function formatStaffName(name) {
  return String(name || '').replace(/\s*\(@[^)]+\)\s*$/, '').trim()
}

export function isWithinOneHour(iso) {
  if (!iso) return false
  const diff = Date.now() - new Date(iso).getTime()
  return diff >= 0 && diff < 60 * 60 * 1000
}

export function buildWhatsAppUrl(phone, message) {
  const digits = String(phone || '').replace(/\D/g, '')
  if (digits.length < 6) return ''
  const normalized = digits.startsWith('0')
    ? `62${digits.slice(1)}`
    : digits.startsWith('62')
      ? digits
      : `62${digits}`
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`
}
