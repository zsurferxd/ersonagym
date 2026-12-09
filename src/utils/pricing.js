export const DEFAULT_PRICING_CONFIG = {
  categories: [
    { id: 'anak', name: 'Anak-anak' },
    { id: 'dewasa', name: 'Dewasa' },
    { id: 'anak_sekolah', name: 'Anak Sekolah' },
    { id: 'gym', name: 'Gym' },
  ],
  schedules: [
    {
      id: 'reguler',
      name: 'Senin - Sabtu',
      days: [1, 2, 3, 4, 5, 6],
      prices: { anak: 25000, dewasa: 30000, anak_sekolah: 20000, gym: 30000 },
    },
    {
      id: 'minggu',
      name: 'Minggu',
      days: [0],
      prices: { anak: 30000, dewasa: 40000, anak_sekolah: 20000, gym: 40000 },
    },
  ],
  overrides: [],
}

export function normalizePricingConfig(raw) {
  if (!raw || typeof raw !== 'object') return DEFAULT_PRICING_CONFIG
  const categories = Array.isArray(raw.categories)
    ? raw.categories
        .filter((c) => c && typeof c.id === 'string' && c.id.trim())
        .map((c) => ({ id: c.id, name: String(c.name || c.id).trim() }))
    : []
  const schedules = Array.isArray(raw.schedules)
    ? raw.schedules
        .filter((s) => s && typeof s.id === 'string' && s.id.trim())
        .map((s) => ({
          id: s.id,
          name: String(s.name || 'Jadwal').trim(),
          days: Array.isArray(s.days)
            ? s.days.map(Number).filter((d) => d >= 0 && d <= 6)
            : [],
          prices: Object.fromEntries(
            Object.entries(s.prices || {}).map(([key, value]) => [
              key,
              Math.max(0, Math.round(Number(value) || 0)),
            ])
          ),
        }))
    : []
  const overrides = Array.isArray(raw.overrides)
    ? raw.overrides
        .filter((o) => o && /^\d{4}-\d{2}-\d{2}$/.test(String(o.date || '')) && o.scheduleId)
        .map((o) => ({
          date: o.date,
          scheduleId: o.scheduleId,
          note: String(o.note || '').trim(),
        }))
    : []
  return { categories, schedules, overrides }
}

/**
 * Picks the schedule for a local date key (YYYY-MM-DD): explicit date override
 * first, then the schedule whose weekday list contains that day.
 */
export function resolveDayPricing(pricingConfig, dateKey) {
  const config = normalizePricingConfig(pricingConfig)
  const [y, m, d] = String(dateKey || '').split('-').map(Number)
  const weekday = y && m && d ? new Date(Date.UTC(y, m - 1, d)).getUTCDay() : new Date().getDay()
  const override = config.overrides.find((o) => o.date === dateKey) || null
  const schedule = override
    ? config.schedules.find((s) => s.id === override.scheduleId) || null
    : config.schedules.find((s) => s.days.includes(weekday)) || null
  const label = String(override?.note || '').trim() || schedule?.name || ''
  return {
    categories: config.categories,
    schedule,
    override,
    label,
    prices: schedule?.prices || {},
  }
}
