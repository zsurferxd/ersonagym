import { GYM_PRICING, ensureSeeded } from './seedData'
import { STORAGE_KEYS, clearDemoStorage, readStorage, writeStorage } from './storageClient'

export const settingsRepo = {
  getSettings() {
    ensureSeeded()
    const saved = readStorage(STORAGE_KEYS.SETTINGS, {})
    return {
      demoRole: saved.demoRole === 'kasir' ? 'kasir' : 'owner',
      language: saved.language === 'en' ? 'en' : 'id',
      businessName: saved.businessName || 'Ersona Gym',
      walkinPrice:
        typeof saved.walkinPrice === 'number'
          ? saved.walkinPrice
          : GYM_PRICING.WALKIN_PRICE,
      memberMonthlyPrice:
        typeof saved.memberMonthlyPrice === 'number'
          ? saved.memberMonthlyPrice
          : GYM_PRICING.MEMBER_MONTHLY_PRICE,
    }
  },

  setDemoRole(role) {
    const current = this.getSettings()
    const updated = { ...current, demoRole: role === 'kasir' ? 'kasir' : 'owner' }
    writeStorage(STORAGE_KEYS.SETTINGS, updated)
    return updated
  },

  setLanguage(lang) {
    const current = this.getSettings()
    const updated = { ...current, language: lang === 'en' ? 'en' : 'id' }
    writeStorage(STORAGE_KEYS.SETTINGS, updated)
    return updated
  },

  updatePricing({ walkinPrice, memberMonthlyPrice }) {
    const current = this.getSettings()
    const updated = {
      ...current,
      walkinPrice: Math.max(0, Number(walkinPrice) || 0),
      memberMonthlyPrice: Math.max(0, Number(memberMonthlyPrice) || 0),
    }
    writeStorage(STORAGE_KEYS.SETTINGS, updated)
    return updated
  },

  resetDemoData() {
    clearDemoStorage()
    ensureSeeded(true)
    return this.getSettings()
  },
}
