import { uploadWebpToR2 } from '../lib/mediaClient'
import { fetchAllRows, supabase } from '../lib/supabase'
import { formatStaffName, getLocalDateKey } from '../utils/formatters'

function mapLedger(row) {
  return {
    id: row.id,
    type: row.type === 'expense' ? 'expense' : 'income',
    title: row.title,
    category: row.category,
    amount: Number(row.amount) || 0,
    paymentMethod: row.payment_method || 'Tunai',
    notes: row.notes || '',
    receiptUrl: row.receipt_url || null,
    recordedBy: row.recorded_by || null,
    recordedByName: formatStaffName(row.recorded_by_name),
    createdAt: row.created_at,
  }
}

const LEDGER_COLUMNS =
  'id, type, title, category, amount, payment_method, notes, receipt_url, recorded_by, recorded_by_name, created_at'

export const ledgerRepo = {
  async getAll() {
    const { data, error } = await fetchAllRows((from, to) =>
      supabase
        .from('ledger_entries')
        .select(LEDGER_COLUMNS)
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to)
    )

    if (error) {
      if (error.code === '42501') return []
      throw new Error(error.message || 'Gagal memuat catatan keuangan.')
    }
    return (data || []).map(mapLedger)
  },

  getInRangeFromList(entries = [], startKey, endKey) {
    return entries.filter((item) => {
      const key = getLocalDateKey(item.createdAt)
      return key >= startKey && key <= endKey
    })
  },

  async addEntry({
    type,
    title,
    category,
    amount,
    date,
    notes = '',
    paymentMethod = 'Tunai',
    receiptWebp = null,
  }) {
    const now = new Date()
    const wibTime = new Date(now.getTime() + 7 * 3600000).toISOString().slice(11, 23)
    const createdAt = date ? `${date}T${wibTime}+07:00` : now.toISOString()
    const receiptUrl =
      type === 'expense' && receiptWebp ? await uploadWebpToR2(receiptWebp, 'receipts') : null

    const { data, error } = await supabase
      .from('ledger_entries')
      .insert({
        type: type === 'expense' ? 'expense' : 'income',
        title: title.trim(),
        category: category.trim() || (type === 'expense' ? 'Operasional' : 'Lainnya'),
        amount: Math.max(0, Math.round(Number(amount) || 0)),
        payment_method: paymentMethod,
        notes: notes.trim(),
        created_at: createdAt,
        receipt_url: receiptUrl,
      })
      .select(LEDGER_COLUMNS)
      .single()

    if (error) throw new Error(error.message || 'Gagal menyimpan catatan keuangan.')
    return mapLedger(data)
  },

  async deleteEntry(entryId) {
    const { error } = await supabase.rpc('owner_soft_delete_item', {
      p_target_type: 'ledger_entry',
      p_target_id: entryId,
      p_reason: 'Dihapus Owner dari Buku Kas',
    })

    if (error) throw new Error(error.message || 'Gagal memindahkan catatan keuangan ke tong sampah.')
    return true
  },
}
