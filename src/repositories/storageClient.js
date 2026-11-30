export const STORAGE_KEYS = {
  MEMBERS: 'ersona_demo_v2_members',
  VISITS: 'ersona_demo_v2_visits',
  POS_ITEMS: 'ersona_demo_v2_pos_items',
  TRANSACTIONS: 'ersona_demo_v2_transactions',
  LEDGER: 'ersona_demo_v2_ledger',
  SHIFTS: 'ersona_demo_v2_shifts',
  SETTINGS: 'ersona_demo_v2_settings',
  INITIALIZED: 'ersona_demo_v2_initialized',
}

export function generateId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

export function readStorage(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key)
    if (raw === null) return fallback
    return JSON.parse(raw)
  } catch {
    return fallback
  }
}

export function writeStorage(key, value) {
  window.localStorage.setItem(key, JSON.stringify(value))
}

export function clearDemoStorage() {
  Object.values(STORAGE_KEYS).forEach((key) => {
    window.localStorage.removeItem(key)
  })
}
