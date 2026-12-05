import { supabase } from '../lib/supabase'
import { normalizePricingConfig } from '../utils/pricing'

export { DEFAULT_PRICING_CONFIG, resolveDayPricing } from '../utils/pricing'

const DEFAULT_PRICING = {
  WALKIN_PRICE: 30000,
  MEMBER_MONTHLY_PRICE: 175000,
}

export const DEFAULT_WA_RECEIPT_TEMPLATE = `*COSTA GYM - Struk Digital*
No: {no_struk}
Tanggal: {tanggal}
Pelanggan: {nama}
Kategori: {kategori}

{rincian}

*Total: {total}*
Metode: {metode}
{link_kartu}

Terima kasih telah berolahraga di Costa Gym.`

export function formatWaReceiptMessage({
  template,
  receiptNo,
  dateText,
  customerName,
  category,
  itemLines,
  totalText,
  paymentMethod,
  memberCardUrl = '',
}) {
  const baseTemplate =
    typeof template === 'string' && template.trim()
      ? template
      : DEFAULT_WA_RECEIPT_TEMPLATE

  const cardLine = memberCardUrl ? `Kartu Member Digital: ${memberCardUrl}` : ''

  return baseTemplate
    .replaceAll('{no_struk}', receiptNo || '-')
    .replaceAll('{tanggal}', dateText || '-')
    .replaceAll('{nama}', customerName || 'Pelanggan')
    .replaceAll('{kategori}', category || '-')
    .replaceAll('{rincian}', itemLines || '-')
    .replaceAll('{total}', totalText || 'Rp0')
    .replaceAll('{metode}', paymentMethod || '-')
    .replaceAll('{link_kartu}', cardLine)
    .split('\n')
    .reduce((acc, line, idx, arr) => {
      // Collapse consecutive empty lines produced when {link_kartu} is empty
      if (line.trim() === '' && idx > 0 && arr[idx - 1].trim() === '') {
        return acc
      }
      acc.push(line)
      return acc
    }, [])
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function mapSettingsRow(data) {
  return {
    language: 'id',
    businessName: data?.business_name || 'Costa Gym',
    walkinPrice:
      typeof data?.walkin_price === 'number'
        ? data.walkin_price
        : DEFAULT_PRICING.WALKIN_PRICE,
    memberMonthlyPrice:
      typeof data?.member_monthly_price === 'number'
        ? data.member_monthly_price
        : DEFAULT_PRICING.MEMBER_MONTHLY_PRICE,
    waReceiptTemplate: data?.wa_receipt_template || DEFAULT_WA_RECEIPT_TEMPLATE,
    pricingConfig: normalizePricingConfig(data?.pricing_config),
    lastRetentionCleanupAt: data?.last_retention_cleanup_at || null,
    updatedAt: data?.updated_at || null,
  }
}

export const settingsRepo = {
  async getSettings() {
    const { data, error } = await supabase
      .from('settings')
      .select(
        'business_name, walkin_price, member_monthly_price, wa_receipt_template, pricing_config, last_retention_cleanup_at, updated_at'
      )
      .eq('id', 1)
      .single()

    if (error) {
      throw new Error(error.message || 'Gagal memuat pengaturan.')
    }

    return mapSettingsRow(data)
  },

  async updatePricing({ walkinPrice, memberMonthlyPrice, waReceiptTemplate, pricingConfig }) {
    const nextWalkin = Math.max(0, Math.round(Number(walkinPrice) || 0))
    const nextMember = Math.max(0, Math.round(Number(memberMonthlyPrice) || 0))
    const payload = {
      walkin_price: nextWalkin,
      member_monthly_price: nextMember,
    }

    if (pricingConfig) {
      payload.pricing_config = normalizePricingConfig(pricingConfig)
    }

    if (typeof waReceiptTemplate === 'string') {
      payload.wa_receipt_template = waReceiptTemplate.trim() || DEFAULT_WA_RECEIPT_TEMPLATE
    }

    const { data, error } = await supabase
      .from('settings')
      .update(payload)
      .eq('id', 1)
      .select(
        'business_name, walkin_price, member_monthly_price, wa_receipt_template, pricing_config, last_retention_cleanup_at, updated_at'
      )
      .single()

    if (error) {
      throw new Error(error.message || 'Gagal memperbarui pengaturan.')
    }

    return mapSettingsRow(data)
  },

  async updateWaTemplate(waReceiptTemplate) {
    const cleanTemplate =
      typeof waReceiptTemplate === 'string' && waReceiptTemplate.trim()
        ? waReceiptTemplate.trim()
        : DEFAULT_WA_RECEIPT_TEMPLATE

    const { data, error } = await supabase
      .from('settings')
      .update({ wa_receipt_template: cleanTemplate })
      .eq('id', 1)
      .select(
        'business_name, walkin_price, member_monthly_price, wa_receipt_template, pricing_config, last_retention_cleanup_at, updated_at'
      )
      .single()

    if (error) {
      throw new Error(error.message || 'Gagal memperbarui template pesan WhatsApp.')
    }

    return mapSettingsRow(data)
  },
}
