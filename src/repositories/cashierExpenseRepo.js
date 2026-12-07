import { fetchAllRows, supabase } from '../lib/supabase'

function mapExpense(row) {
  return {
    id: row.id,
    title: row.title,
    amount: Number(row.amount) || 0,
    paymentMethod: row.payment_method,
    notes: row.notes || '',
    recordedByName: row.recorded_by_name || '',
    createdAt: row.created_at,
  }
}

export const cashierExpenseRepo = {
  async getAll() {
    const { data, error } = await fetchAllRows((from, to) =>
      supabase
        .from('cashier_expenses')
        .select('id, title, amount, payment_method, notes, recorded_by_name, created_at')
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to)
    )
    if (error) {
      if (error.code === '42501') return []
      throw new Error(error.message || 'Gagal memuat pengeluaran kasir.')
    }
    return (data || []).map(mapExpense)
  },

  async create({ title, amount, paymentMethod, notes = '' }) {
    const { data, error } = await supabase.rpc('create_cashier_expense', {
      p_title: String(title || '').trim(),
      p_amount: Math.round(Number(amount) || 0),
      p_payment_method: paymentMethod,
      p_notes: String(notes || '').trim(),
    })
    if (error || !data) {
      throw new Error(error?.message || 'Gagal menyimpan pengeluaran kasir.')
    }
    return mapExpense(data)
  },

  async remove(id, reason = '') {
    const { error } = await supabase.rpc('delete_cashier_expense', {
      p_id: id,
      p_reason: String(reason || '').trim(),
    })
    if (error) {
      throw new Error(error.message || 'Gagal menghapus pengeluaran kasir.')
    }
    return true
  },
}
