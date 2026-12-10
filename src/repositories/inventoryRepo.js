import { fetchAllRows, supabase } from '../lib/supabase'
import { getLocalDateKey } from '../utils/formatters'
import { computeStockReport as buildStockReport } from '../utils/inventoryReport'

function mapItem(row) {
  return {
    id: row.id,
    name: row.name,
    unit: row.unit || 'pcs',
    stock: Number(row.stock) || 0,
    minStock: Number(row.min_stock) || 0,
    costPrice: Number(row.cost_price) || 0,
    sellPrice: Number(row.sell_price) || 0,
    posItemId: row.pos_item_id || null,
    isForSale: row.is_for_sale !== false,
    isActive: row.is_active !== false,
    createdAt: row.created_at,
  }
}

function mapMovement(row) {
  return {
    id: row.id,
    itemId: row.item_id,
    type: row.type,
    saleReversal: row.sale_reversal,
    qty: Number(row.qty) || 0,
    unitCost: Number(row.unit_cost) || 0,
    note: row.note || '',
    refTransactionId: row.ref_transaction_id || null,
    recordedByName: row.recorded_by_name || '',
    createdAt: row.created_at,
  }
}

export const inventoryRepo = {
  async getItems() {
    const { data, error } = await fetchAllRows((from, to) =>
      supabase
        .from('inventory_items')
        .select(
          'id, name, unit, stock, min_stock, cost_price, sell_price, pos_item_id, is_for_sale, is_active, created_at'
        )
        .is('deleted_at', null)
        .order('name', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to)
    )
    if (error) throw new Error(error.message || 'Gagal memuat stok barang.')
    return (data || []).map(mapItem)
  },

  async getMovements() {
    const { data, error } = await fetchAllRows((from, to) =>
      supabase
        .from('inventory_movements')
        .select(
          'id, item_id, type, qty, unit_cost, note, ref_transaction_id, recorded_by_name, created_at, sale_reversal'
        )
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to)
    )
    if (error) throw new Error(error.message || 'Gagal memuat riwayat stok.')
    return (data || []).map(mapMovement)
  },

  async createItem({ name, unit, stock, minStock, sellPrice, isForSale = true, category = 'Belanja Stok' }) {
    const { data, error } = await supabase.rpc('inventory_create_item', {
      p_name: name,
      p_unit: unit,
      p_stock: Math.max(0, Number(stock) || 0),
      p_min_stock: Math.max(0, Number(minStock) || 0),
      p_sell_price: Math.max(0, Math.round(Number(sellPrice) || 0)),
      p_category: category || 'Belanja Stok',
      p_is_for_sale: Boolean(isForSale),
    })
    if (error || !data) throw new Error(error?.message || 'Gagal menambah barang.')
    return mapItem(data)
  },

  async updateItem({ itemId, name, unit, minStock, sellPrice, category = null }) {
    const { data, error } = await supabase.rpc('inventory_update_item', {
      p_item_id: itemId,
      p_name: name,
      p_unit: unit || 'pcs',
      p_min_stock: Math.max(0, Number(minStock) || 0),
      p_sell_price: Math.max(0, Math.round(Number(sellPrice) || 0)),
      p_category: category || null,
    })
    if (error || !data) throw new Error(error?.message || 'Gagal memperbarui barang.')
    return mapItem(data)
  },

  async setForSale(itemId, forSale, sellPrice = null, category = 'Belanja Stok') {
    const { data, error } = await supabase.rpc('inventory_set_for_sale', {
      p_item_id: itemId,
      p_for_sale: Boolean(forSale),
      p_sell_price: sellPrice === null ? null : Math.max(0, Math.round(Number(sellPrice) || 0)),
      p_category: category || 'Belanja Stok',
    })
    if (error || !data) throw new Error(error?.message || 'Gagal mengubah status jual barang.')
    return mapItem(data)
  },

  async recordMovement({ itemId, type, qty, note = '' }) {
    const { data, error } = await supabase.rpc('inventory_record_movement', {
      p_item_id: itemId,
      p_type: type,
      p_qty: Number(qty) || 0,
      p_note: note,
    })
    if (error || !data) throw new Error(error?.message || 'Gagal menyimpan mutasi stok.')
    return mapItem(data)
  },

  async setActive(itemId, active) {
    const { error } = await supabase.rpc('inventory_set_active', {
      p_item_id: itemId,
      p_active: active,
    })
    if (error) throw new Error(error.message || 'Gagal memperbarui status barang.')
  },

  getMovementsInRange(movements = [], startKey, endKey) {
    return movements.filter((m) => {
      const key = getLocalDateKey(m.createdAt)
      return key >= startKey && key <= endKey
    })
  },

  computeStockReport(items = [], movements = [], startKey, endKey) {
    return buildStockReport(items, movements, startKey, endKey)
  },
}
