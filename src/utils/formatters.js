const rupiahFormatter = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 0,
})

const dateFormatter = new Intl.DateTimeFormat('id-ID', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
})

const dateTimeFormatter = new Intl.DateTimeFormat('id-ID', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

const timeFormatter = new Intl.DateTimeFormat('id-ID', {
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

export function daysRemaining(endDateIso) {
  const now = new Date()
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const end = new Date(endDateIso)
  const endStart = new Date(end.getFullYear(), end.getMonth(), end.getDate())
  return Math.round((endStart - todayStart) / (1000 * 60 * 60 * 24))
}

export function getMemberStatus(endDateIso) {
  const days = daysRemaining(endDateIso)
  if (days < 0) return 'expired'
  if (days <= 7) return 'hampir_habis'
  return 'aktif'
}

export function getLocalDateKey(iso) {
  const d = new Date(iso)
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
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
  const normalized = digits.startsWith('0')
    ? `62${digits.slice(1)}`
    : digits.startsWith('62')
      ? digits
      : `62${digits}`
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`
}
