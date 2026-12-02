import { supabase } from '../lib/supabase'
import { getLocalDateKey } from '../utils/formatters'

function mapLedger(row) {
  return {
    id: row.id,
    type: row.type === 'expense' ? 'expense' : 'income',
    title: row.title,
    category: row.category,
    amount: Number(row.amount) || 0,
    paymentMethod: row.payment_method || 'Tunai',
    notes: row.notes || '',
    createdAt: row.created_at,
  }
}

export const ledgerRepo = {
  async getAll() {
    const { data, error } = await supabase
      .from('ledger_entries')
      .select('id, type, title, category, amount, payment_method, notes, created_at')
      .order('created_at', { ascending: false })

    if (error) {
      // RLS returns permission error if user lacks 'dashboard' permission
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

  async addEntry({ type, title, category, amount, date, notes = '', paymentMethod = 'Tunai' }) {
    let createdAt = new Date().toISOString()
    if (date) {
      const now = new Date()
      const [y, m, d] = String(date).split('-').map(Number)
      if (y && m && d) {
        createdAt = new Date(
          y,
          m - 1,
          d,
          now.getHours(),
          now.getMinutes(),
          now.getSeconds()
        ).toISOString()
      }
    }

    const {
      data: { user },
    } = await supabase.auth.getUser()

    const { data, error } = await supabase
      .from('ledger_entries')
      .insert({
        type: type === 'expense' ? 'expense' : 'income',
        title: title.trim(),
        category: category.trim() || (type === 'expense' ? 'Operasional' : 'Lainnya'),
        amount: Math.max(0, Math.round(Number(amount) || 0)),
        payment_method: paymentMethod,
        notes: notes.trim(),
        recorded_by: user?.id || null,
        created_at: createdAt,
      })
      .select('id, type, title, category, amount, payment_method, notes, created_at')
      .single()

    if (error) throw new Error(error.message || 'Gagal menyimpan catatan keuangan.')
    return mapLedger(data)
  },

  async deleteEntry(entryId) {
    const { error } = await supabase.from('ledger_entries').delete().eq('id', entryId)
    if (error) throw new Error(error.message || 'Gagal menghapus catatan keuangan.')
    return true
  },
}
