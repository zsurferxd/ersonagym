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

export function getMemberStatus(endDateIso, firstStart, now = new Date()) {
  if (firstStart && daysRemaining(firstStart, now) > 0) return 'belum_aktif'
  const days = daysRemaining(endDateIso, now)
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

export function isWithinDirectDeleteWindow(iso, hours = 8) {
  if (!iso) return false
  const ts = new Date(iso).getTime()
  if (Number.isNaN(ts)) return false
  const diff = Date.now() - ts
  // Tolerate up to 5 minutes of client/server clock skew so newly created records
  // immediately qualify for direct delete without waiting for a refresh.
  return diff >= -5 * 60 * 1000 && diff < hours * 60 * 60 * 1000
}

export function isWithinOneHour(iso) {
  return isWithinDirectDeleteWindow(iso, 8)
}

export function buildWhatsAppUrl(phone, message) {
  const digits = String(phone || '').replace(/\D/g, '')
  if (digits.length < 6) return ''
  // Only add the Indonesian code when the number looks local; foreign numbers go as entered.
  const normalized = digits.startsWith('62')
    ? digits
    : digits.startsWith('0')
      ? `62${digits.slice(1)}`
      : /^8\d{8,11}$/.test(digits)
        ? `62${digits}`
        : digits
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`
}
