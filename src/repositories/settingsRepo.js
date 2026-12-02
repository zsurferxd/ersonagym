import { supabase } from '../lib/supabase'

const LANG_KEY = 'costagym_ui_lang'

export const DEFAULT_PRICING = {
  WALKIN_PRICE: 30000,
  MEMBER_MONTHLY_PRICE: 175000,
}

export const settingsRepo = {
  getLanguage() {
    try {
      const saved = window.localStorage.getItem(LANG_KEY)
      return saved === 'en' ? 'en' : 'id'
    } catch {
      return 'id'
    }
  },

  setLanguage(lang) {
    const next = lang === 'en' ? 'en' : 'id'
    try {
      window.localStorage.setItem(LANG_KEY, next)
    } catch {
      // Ignore storage failures
    }
    return next
  },

  async getSettings() {
    const { data, error } = await supabase
      .from('settings')
      .select('business_name, walkin_price, member_monthly_price, updated_at')
      .eq('id', 1)
      .single()

    if (error) {
      throw new Error(error.message || 'Gagal memuat pengaturan tarif.')
    }

    return {
      language: this.getLanguage(),
      businessName: data?.business_name || 'Costa Gym',
      walkinPrice:
        typeof data?.walkin_price === 'number'
          ? data.walkin_price
          : DEFAULT_PRICING.WALKIN_PRICE,
      memberMonthlyPrice:
        typeof data?.member_monthly_price === 'number'
          ? data.member_monthly_price
          : DEFAULT_PRICING.MEMBER_MONTHLY_PRICE,
      updatedAt: data?.updated_at || null,
    }
  },

  async updatePricing({ walkinPrice, memberMonthlyPrice }) {
    const nextWalkin = Math.max(0, Math.round(Number(walkinPrice) || 0))
    const nextMember = Math.max(0, Math.round(Number(memberMonthlyPrice) || 0))

    const { data, error } = await supabase
      .from('settings')
      .update({
        walkin_price: nextWalkin,
        member_monthly_price: nextMember,
      })
      .eq('id', 1)
      .select('business_name, walkin_price, member_monthly_price, updated_at')
      .single()

    if (error) {
      throw new Error(error.message || 'Gagal memperbarui tarif.')
    }

    return {
      language: this.getLanguage(),
      businessName: data.business_name,
      walkinPrice: data.walkin_price,
      memberMonthlyPrice: data.member_monthly_price,
      updatedAt: data.updated_at,
    }
  },
}
