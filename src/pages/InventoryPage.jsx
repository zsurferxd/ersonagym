import { useId, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { DeleteOrRequestModal } from '../components/DeleteOrRequestModal'
import { hasStaffPermission } from '../repositories/authRepo'
import { inventoryRepo } from '../repositories/inventoryRepo'
import { posRepo } from '../repositories/posRepo'
import {
  formatDate,
  formatDateTime,
  formatRupiah,
  isWithinDirectDeleteWindow,
  reportStartKey,
} from '../utils/formatters'
import { t } from '../utils/i18n'
import { useHistoryBack } from '../utils/useHistoryBack'
import { useTodayKey } from '../utils/useTodayKey'

const MOVE_LABEL = {
  in: 'Masuk',
  out: 'Keluar',
  sale: 'Penjualan Kasir',
  adjustment: 'Stok Opname',
}

function formatQty(value) {
  return Number(value || 0).toLocaleString('id-ID', { maximumFractionDigits: 2 })
}

function signedLabel(movement) {
  if (movement.type === 'in') return `+${formatQty(movement.qty)}`
  if (movement.type === 'out' || movement.type === 'sale') return `-${formatQty(movement.qty)}`
  return `${movement.qty > 0 ? '+' : ''}${formatQty(movement.qty)}`
}

export function InventoryPage({
  lang = 'id',
  profile,
  items = [],
  movements = [],
  catalog = [],
  onRefresh,
}) {
  const formId = useId()
  const todayKey = useTodayKey()
  const [tab, setTab] = useState('stock')
  const [error, setError] = useState('')
  const [statusMessage, setStatusMessage] = useState('')
  const [deleteTarget, setDeleteTarget] = useState(null)

  useHistoryBack(Boolean(deleteTarget), () => setDeleteTarget(null), 'inv-delete')

  const [preset, setPreset] = useState('monthThis')
  const [customStart, setCustomStart] = useState(() => reportStartKey('monthThis', todayKey))
  const [customEnd, setCustomEnd] = useState(() => todayKey)

  const [showAdd, setShowAdd] = useState(false)
  const [addForm, setAddForm] = useState({
    name: '',
    unit: 'pcs',
    stock: '',
    minStock: '',
    sellPrice: '',
    isForSale: true,
  })
  const [savingAdd, setSavingAdd] = useState(false)

  const [editingStockItem, setEditingStockItem] = useState(null)
  const [savingEditStock, setSavingEditStock] = useState(false)

  const [showAddMenu, setShowAddMenu] = useState(false)
  const [menuForm, setMenuForm] = useState({ name: '', category: 'Minuman', price: '' })
  const [editingMenuItem, setEditingMenuItem] = useState(null)
  const [savingMenu, setSavingMenu] = useState(false)
  const [busyMenuId, setBusyMenuId] = useState(null)

  const [moveTarget, setMoveTarget] = useState(null)
  const [moveType, setMoveType] = useState('in')
  const [moveQty, setMoveQty] = useState('')
  const [moveNote, setMoveNote] = useState('')
  const [savingMove, setSavingMove] = useState(false)
  const [busyItemId, setBusyItemId] = useState(null)

  useHistoryBack(Boolean(moveTarget), () => setMoveTarget(null), 'inventory-move')
  useHistoryBack(Boolean(editingStockItem), () => setEditingStockItem(null), 'inventory-edit')
  useHistoryBack(showAddMenu, () => setShowAddMenu(false), 'inventory-add-menu')
  useHistoryBack(Boolean(editingMenuItem), () => setEditingMenuItem(null), 'inventory-edit-menu')

  const stockByPosItemId = useMemo(() => {
    const map = new Map()
    items.forEach((item) => {
      if (item.posItemId) map.set(item.posItemId, item)
    })
    return map
  }, [items])

  const { startKey, endKey } = useMemo(() => {
    if (preset === 'customRange') {
      return { startKey: customStart || todayKey, endKey: customEnd || todayKey }
    }
    return { startKey: reportStartKey(preset, todayKey), endKey: todayKey }
  }, [preset, customStart, customEnd, todayKey])

  const activeItems = useMemo(() => items.filter((i) => i.isActive), [items])
  const lowStockCount = useMemo(
    () => activeItems.filter((i) => i.stock <= i.minStock).length,
    [activeItems]
  )
  const movementsInRange = useMemo(
    () => inventoryRepo.getMovementsInRange(movements, startKey, endKey),
    [movements, startKey, endKey]
  )
  const itemNameById = useMemo(
    () => new Map(items.map((item) => [item.id, item])),
    [items]
  )
  const report = useMemo(
    () => inventoryRepo.computeStockReport(items, movements, startKey, endKey),
    [items, movements, startKey, endKey]
  )

  const resetMessages = () => {
    setError('')
    setStatusMessage('')
  }

  const handleAdd = async (e) => {
    e.preventDefault()
    resetMessages()
    if (!addForm.name.trim()) return
    setSavingAdd(true)
    try {
      await inventoryRepo.createItem({
        name: addForm.name.trim(),
        unit: addForm.unit.trim() || 'pcs',
        stock: addForm.stock,
        minStock: addForm.minStock,
        sellPrice: addForm.sellPrice,
        isForSale: addForm.isForSale,
      })
      setAddForm({
        name: '',
        unit: 'pcs',
        stock: '',
        minStock: '',
        sellPrice: '',
        isForSale: true,
      })
      setShowAdd(false)
      setStatusMessage(
        addForm.isForSale
          ? 'Barang baru ditambahkan dan tampil di tab Pembayaran.'
          : 'Barang baru ditambahkan ke stok (tidak dijual di Pembayaran).'
      )
      await onRefresh()
    } catch (err) {
      setError(err.message || 'Gagal menambah barang.')
    } finally {
      setSavingAdd(false)
    }
  }

  const openMove = (item, type) => {
    resetMessages()
    setMoveTarget(item)
    setMoveType(type)
    setMoveQty(type === 'opname' ? String(item.stock) : '')
    setMoveNote('')
  }

  const handleSaveMove = async (e) => {
    e.preventDefault()
    if (!moveTarget) return
    resetMessages()
    setSavingMove(true)
    try {
      await inventoryRepo.recordMovement({
        itemId: moveTarget.id,
        type: moveType,
        qty: moveQty,
        note: moveNote.trim(),
      })
      setMoveTarget(null)
      setStatusMessage('Mutasi stok tersimpan.')
      await onRefresh()
    } catch (err) {
      setError(err.message || 'Gagal menyimpan mutasi stok.')
    } finally {
      setSavingMove(false)
    }
  }

  const handleToggleForSale = async (item) => {
    resetMessages()
    setBusyItemId(item.id)
    try {
      const nextForSale = !item.isForSale
      await inventoryRepo.setForSale(item.id, nextForSale)
      setStatusMessage(
        nextForSale
          ? `"${item.name}" sekarang tampil di tab Pembayaran.`
          : `"${item.name}" disembunyikan dari tab Pembayaran (tetap dicatat di stok).`
      )
      await onRefresh()
    } catch (err) {
      setError(err.message || 'Gagal mengubah status jual.')
    } finally {
      setBusyItemId(null)
    }
  }

  const handleSaveEditStock = async (e) => {
    e.preventDefault()
    if (!editingStockItem || !editingStockItem.name.trim()) return
    resetMessages()
    setSavingEditStock(true)
    try {
      await inventoryRepo.updateItem({
        itemId: editingStockItem.id,
        name: editingStockItem.name.trim(),
        unit: editingStockItem.unit.trim() || 'pcs',
        minStock: editingStockItem.minStock,
        sellPrice: editingStockItem.sellPrice,
      })
      setEditingStockItem(null)
      setStatusMessage('Data barang stok diperbarui.')
      await onRefresh()
    } catch (err) {
      setError(err.message || 'Gagal memperbarui barang.')
    } finally {
      setSavingEditStock(false)
    }
  }

  const handleAddExtraMenu = async (e) => {
    e.preventDefault()
    if (!menuForm.name.trim()) return
    resetMessages()
    setSavingMenu(true)
    try {
      await posRepo.addCatalogItem({
        name: menuForm.name.trim(),
        category: menuForm.category.trim() || 'Minuman',
        price: Math.max(0, Math.round(Number(menuForm.price) || 0)),
      })
      setMenuForm({ name: '', category: 'Minuman', price: '' })
      setShowAddMenu(false)
      setStatusMessage('Menu baru di luar stok ditambahkan ke tab Pembayaran.')
      await onRefresh()
    } catch (err) {
      setError(err.message || 'Gagal menambah menu.')
    } finally {
      setSavingMenu(false)
    }
  }

  const handleSaveEditMenu = async (e) => {
    e.preventDefault()
    if (!editingMenuItem || !editingMenuItem.name.trim()) return
    resetMessages()
    setSavingMenu(true)
    try {
      const linkedStock = stockByPosItemId.get(editingMenuItem.id)
      if (linkedStock) {
        await inventoryRepo.updateItem({
          itemId: linkedStock.id,
          name: editingMenuItem.name.trim(),
          unit: linkedStock.unit,
          minStock: linkedStock.minStock,
          sellPrice: Math.max(0, Math.round(Number(editingMenuItem.price) || 0)),
          category: editingMenuItem.category.trim() || 'Belanja Stok',
        })
      } else {
        await posRepo.updateCatalogItem({
          id: editingMenuItem.id,
          name: editingMenuItem.name.trim(),
          category: editingMenuItem.category.trim() || 'Minuman',
          price: Math.max(0, Math.round(Number(editingMenuItem.price) || 0)),
        })
      }
      setEditingMenuItem(null)
      setStatusMessage('Produk jualan diperbarui.')
      await onRefresh()
    } catch (err) {
      setError(err.message || 'Gagal memperbarui produk.')
    } finally {
      setSavingMenu(false)
    }
  }

  const handleRemoveFromSale = async (menuItem) => {
    resetMessages()
    setBusyMenuId(menuItem.id)
    try {
      const linkedStock = stockByPosItemId.get(menuItem.id)
      if (linkedStock) {
        await inventoryRepo.setForSale(linkedStock.id, false)
        setStatusMessage(`"${menuItem.name}" tidak lagi dijual (tetap ada di daftar stok).`)
      } else {
        await posRepo.deactivateCatalogItem(menuItem.id)
        setStatusMessage(`Menu "${menuItem.name}" dinonaktifkan.`)
      }
      await onRefresh()
    } catch (err) {
      setError(err.message || 'Gagal menonaktifkan produk.')
    } finally {
      setBusyMenuId(null)
    }
  }

  const handleToggleActive = async (item) => {
    resetMessages()
    setBusyItemId(item.id)
    try {
      await inventoryRepo.setActive(item.id, !item.isActive)
      setStatusMessage(
        item.isActive
          ? `"${item.name}" dinonaktifkan dan hilang dari menu kasir.`
          : `"${item.name}" diaktifkan kembali.`
      )
      await onRefresh()
    } catch (err) {
      setError(err.message || 'Gagal memperbarui status barang.')
    } finally {
      setBusyItemId(null)
    }
  }

  const rangeBar = (
    <div className="flex flex-wrap items-center gap-2">
      {['today', 'last7Days', 'monthThis', 'customRange'].map((key) => (
        <button
          key={key}
          type="button"
          onClick={() => setPreset(key)}
          className={`min-h-[34px] rounded px-2.5 text-xs font-semibold ${
            preset === key ? 'bg-abyssal text-white' : 'bg-canvas text-ink-muted hover:text-abyssal'
          }`}
        >
          {t(lang, key)}
        </button>
      ))}
      {preset === 'customRange' ? (
        <span className="flex flex-wrap items-center gap-1.5">
          <input
            type="date"
            aria-label="Tanggal mulai"
            value={customStart}
            onChange={(e) => setCustomStart(e.target.value)}
            className="min-h-[34px] rounded border border-border-subtle bg-white px-2 font-mono text-xs text-abyssal"
          />
          <span className="text-xs text-ink-muted">{t(lang, 'to')}</span>
          <input
            type="date"
            aria-label="Tanggal akhir"
            value={customEnd}
            onChange={(e) => setCustomEnd(e.target.value)}
            className="min-h-[34px] rounded border border-border-subtle bg-white px-2 font-mono text-xs text-abyssal"
          />
        </span>
      ) : (
        <span className="font-mono text-[11px] text-ink-muted tabular-nums">
          {startKey} - {endKey}
        </span>
      )}
    </div>
  )

  return (
    <div className="space-y-6">
      {error ? (
        <div className="rounded border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-signal-danger">
          {error}
        </div>
      ) : null}
      {statusMessage ? (
        <div
          role="status"
          className="rounded border border-emerald-200 bg-[#F0FDF4] px-4 py-2.5 text-xs font-semibold text-signal-success"
        >
          {statusMessage}
        </div>
      ) : null}

      <nav className="flex flex-wrap items-center gap-2 rounded-lg border border-border-subtle bg-surface p-2">
        {[
          { id: 'stock', label: 'Daftar Stok' },
          { id: 'history', label: 'Riwayat Stok' },
          { id: 'report', label: 'Laporan Stok' },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`min-h-[40px] rounded-md px-4 text-xs sm:text-sm font-semibold ${
              tab === item.id
                ? 'bg-brand-primary text-white'
                : 'bg-canvas text-ink-muted hover:bg-surface-muted hover:text-abyssal'
            }`}
          >
            {item.label}
          </button>
        ))}
        <span className="ml-auto font-mono text-[11px] text-ink-muted tabular-nums">
          {activeItems.length} barang · {lowStockCount} perlu restock
        </span>
      </nav>

      {tab === 'stock' ? (
        <div className="space-y-6">
          <section className="rounded-lg border border-border-subtle bg-surface p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-abyssal">Daftar Stok Barang</h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Atur stok barang dan tentukan barang mana saja yang dijual di tab Pembayaran.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAdd((v) => !v)}
                className="min-h-[38px] rounded-md border border-border-subtle bg-canvas px-3 text-xs font-semibold text-abyssal hover:bg-surface-muted"
              >
                {showAdd ? t(lang, 'cancel') : '+ Tambah Barang'}
              </button>
            </div>

            {showAdd ? (
              <form
                onSubmit={handleAdd}
                className="rounded-md border border-border-subtle bg-canvas p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3"
              >
                <div className="lg:col-span-2">
                  <label htmlFor={`${formId}-name`} className="block text-xs font-semibold text-abyssal mb-1">
                    Nama Barang
                  </label>
                  <input
                    id={`${formId}-name`}
                    type="text"
                    required
                    value={addForm.name}
                    onChange={(e) => setAddForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder="Air mineral, suplemen..."
                    className="w-full min-h-[38px] rounded border border-border-subtle bg-white px-3 text-sm text-abyssal"
                  />
                </div>
                <div>
                  <label htmlFor={`${formId}-unit`} className="block text-xs font-semibold text-abyssal mb-1">
                    Satuan
                  </label>
                  <input
                    id={`${formId}-unit`}
                    type="text"
                    value={addForm.unit}
                    onChange={(e) => setAddForm((p) => ({ ...p, unit: e.target.value }))}
                    className="w-full min-h-[38px] rounded border border-border-subtle bg-white px-3 text-sm text-abyssal"
                  />
                </div>
                <div>
                  <label htmlFor={`${formId}-stock`} className="block text-xs font-semibold text-abyssal mb-1">
                    Stok Awal
                  </label>
                  <input
                    id={`${formId}-stock`}
                    type="number"
                    min={0}
                    step="any"
                    value={addForm.stock}
                    onChange={(e) => setAddForm((p) => ({ ...p, stock: e.target.value }))}
                    className="w-full min-h-[38px] rounded border border-border-subtle bg-white px-3 font-mono text-sm text-abyssal"
                  />
                </div>
                <div>
                  <label htmlFor={`${formId}-min`} className="block text-xs font-semibold text-abyssal mb-1">
                    Stok Minimum
                  </label>
                  <input
                    id={`${formId}-min`}
                    type="number"
                    min={0}
                    step="any"
                    value={addForm.minStock}
                    onChange={(e) => setAddForm((p) => ({ ...p, minStock: e.target.value }))}
                    className="w-full min-h-[38px] rounded border border-border-subtle bg-white px-3 font-mono text-sm text-abyssal"
                  />
                </div>
                <div>
                  <label htmlFor={`${formId}-sell`} className="block text-xs font-semibold text-abyssal mb-1">
                    Harga Jual (Rp)
                  </label>
                  <input
                    id={`${formId}-sell`}
                    type="number"
                    min={0}
                    value={addForm.sellPrice}
                    onChange={(e) => setAddForm((p) => ({ ...p, sellPrice: e.target.value }))}
                    className="w-full min-h-[38px] rounded border border-border-subtle bg-white px-3 font-mono text-sm text-abyssal"
                  />
                </div>
                <div className="sm:col-span-2 lg:col-span-6 flex flex-wrap items-center justify-between gap-3 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-abyssal cursor-pointer">
                    <input
                      type="checkbox"
                      checked={addForm.isForSale}
                      onChange={(e) => setAddForm((p) => ({ ...p, isForSale: e.target.checked }))}
                      className="h-4 w-4 rounded border-border-subtle"
                    />
                    Dijual di tab Pembayaran
                  </label>
                  <button
                    type="submit"
                    disabled={savingAdd}
                    className="min-h-[38px] rounded-md bg-brand-primary px-4 text-xs font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
                  >
                    {savingAdd ? t(lang, 'saving') : 'Simpan Barang'}
                  </button>
                </div>
              </form>
            ) : null}

            {items.length === 0 ? (
              <p className="py-10 text-center text-sm text-ink-muted">
                Belum ada barang. Tambahkan barang untuk mulai mencatat stok.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-border-subtle bg-canvas text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                      <th className="py-3 px-4">Barang</th>
                      <th className="py-3 px-4 text-right">Stok</th>
                      <th className="py-3 px-4 text-right">Min.</th>
                      <th className="py-3 px-4 text-right">Harga Jual</th>
                      <th className="py-3 px-4">Dijual</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">{t(lang, 'actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle text-xs">
                    {items.map((item) => {
                      const low = item.stock <= item.minStock
                      return (
                        <tr key={item.id} className={item.isActive ? 'hover:bg-canvas/60' : 'opacity-60'}>
                          <td className="py-3 px-4">
                            <p className="font-semibold text-abyssal">{item.name}</p>
                            <p className="text-[11px] text-ink-muted">{item.unit}</p>
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold tabular-nums">
                            <span className={low ? 'text-signal-danger' : 'text-abyssal'}>
                              {formatQty(item.stock)}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-ink-muted tabular-nums">
                            {formatQty(item.minStock)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-abyssal tabular-nums">
                            {formatRupiah(item.sellPrice)}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <button
                              type="button"
                              disabled={busyItemId === item.id || !item.isActive}
                              onClick={() => handleToggleForSale(item)}
                              title="Klik untuk ubah status dijual di tab Pembayaran"
                              className={`min-h-[28px] rounded-full px-2.5 text-[11px] font-bold border transition-colors disabled:opacity-50 ${
                                item.isForSale
                                  ? 'border-brand-border bg-brand-tint text-brand-primary-hover hover:bg-brand-tint/80'
                                  : 'border-border-subtle bg-canvas text-ink-muted hover:text-abyssal'
                              }`}
                            >
                              {item.isForSale ? 'Dijual' : 'Tidak Dijual'}
                            </button>
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                                !item.isActive
                                  ? 'bg-canvas text-ink-muted'
                                  : low
                                    ? 'bg-red-100 text-[#B91C1C]'
                                    : 'bg-[#F0FDF4] text-[#15803D]'
                              }`}
                            >
                              {!item.isActive ? 'Nonaktif' : low ? 'Restock' : 'Aman'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => openMove(item, 'in')}
                                className="min-h-[30px] rounded border border-brand-border bg-brand-tint px-2.5 text-[11px] font-semibold text-brand-primary-hover"
                              >
                                Masuk
                              </button>
                              <button
                                type="button"
                                onClick={() => openMove(item, 'out')}
                                className="min-h-[30px] rounded border border-border-subtle bg-surface px-2.5 text-[11px] font-semibold text-abyssal"
                              >
                                Keluar
                              </button>
                              <button
                                type="button"
                                onClick={() => openMove(item, 'opname')}
                                className="min-h-[30px] rounded border border-border-subtle bg-surface px-2.5 text-[11px] font-semibold text-abyssal"
                              >
                                Opname
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingStockItem({
                                    id: item.id,
                                    name: item.name,
                                    unit: item.unit,
                                    minStock: String(item.minStock),
                                    sellPrice: String(item.sellPrice),
                                  })
                                }
                                className="min-h-[30px] rounded border border-border-subtle bg-surface px-2.5 text-[11px] font-semibold text-abyssal hover:bg-surface-muted"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                disabled={busyItemId === item.id}
                                onClick={() => handleToggleActive(item)}
                                className="min-h-[30px] rounded border border-border-subtle bg-surface px-2.5 text-[11px] font-semibold text-abyssal hover:bg-surface-muted disabled:opacity-60"
                              >
                                {item.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                              </button>
                              {!item.isActive ? (() => {
                                const canDirect =
                                  Boolean(profile?.isActive) &&
                                  (hasStaffPermission(profile, 'edit_transactions') ||
                                    isWithinDirectDeleteWindow(item.createdAt, 24))
                                return (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDeleteTarget({
                                        targetType: 'inventory_item',
                                        targetId: item.id,
                                        summary: `Barang Stok: ${item.name} (${item.unit})`,
                                        amount: item.sellPrice,
                                        occurredAt: item.createdAt,
                                        directDeleteOverride: canDirect,
                                      })
                                    }
                                    className={`min-h-[30px] rounded border px-2.5 text-[11px] font-semibold ${
                                      canDirect
                                        ? 'border-red-200 bg-surface text-signal-danger hover:bg-red-50'
                                        : 'border-amber-300 bg-[#FEF3C7] text-[#92400E] hover:bg-amber-200'
                                    }`}
                                  >
                                    {canDirect ? t(lang, 'deleteBtn') : 'Ajukan Hapus'}
                                  </button>
                                )
                              })() : null}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Card Tersendiri: Produk yang Dijual di Tab Pembayaran */}
          <section className="rounded-lg border border-border-subtle bg-surface p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-abyssal">
                  Produk yang Dijual (Tab Pembayaran)
                </h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Daftar semua produk &amp; menu yang tampil di tab Pembayaran, termasuk menu di luar stok.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  resetMessages()
                  setShowAddMenu(true)
                }}
                className="min-h-[38px] rounded-md bg-brand-primary px-3.5 text-xs font-semibold text-white hover:bg-brand-primary-hover"
              >
                + Tambah Menu Di Luar Stok
              </button>
            </div>

            {catalog.length === 0 ? (
              <p className="py-8 text-center text-sm text-ink-muted">
                Belum ada produk yang dijual. Aktifkan status &ldquo;Dijual&rdquo; pada daftar stok di atas atau tambahkan menu di luar stok.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-border-subtle bg-canvas text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                      <th className="py-3 px-4">Nama Produk</th>
                      <th className="py-3 px-4">Kategori</th>
                      <th className="py-3 px-4">Sumber</th>
                      <th className="py-3 px-4 text-right">Harga Jual</th>
                      <th className="py-3 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle text-xs">
                    {catalog.map((menu) => {
                      const linkedStock = stockByPosItemId.get(menu.id)
                      return (
                        <tr key={menu.id} className="hover:bg-canvas/60">
                          <td className="py-3 px-4 font-semibold text-abyssal">
                            {menu.name}
                            {linkedStock ? (
                              <span className="ml-2 font-mono text-[11px] font-normal text-ink-muted">
                                (Sisa {formatQty(linkedStock.stock)} {linkedStock.unit})
                              </span>
                            ) : null}
                          </td>
                          <td className="py-3 px-4 text-ink-muted">{menu.category}</td>
                          <td className="py-3 px-4">
                            <span
                              className={`inline-block rounded px-2 py-0.5 text-[10px] font-bold border ${
                                linkedStock
                                  ? 'border-brand-border bg-brand-tint text-brand-primary-hover'
                                  : 'border-border-subtle bg-canvas text-ink-muted'
                              }`}
                            >
                              {linkedStock ? 'Dari Stok' : 'Di Luar Stok'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-abyssal tabular-nums">
                            {formatRupiah(menu.price)}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingMenuItem({
                                    id: menu.id,
                                    name: menu.name,
                                    category: menu.category || 'Minuman',
                                    price: String(menu.price),
                                  })
                                }
                                className="min-h-[30px] rounded border border-border-subtle bg-surface px-2.5 text-[11px] font-semibold text-abyssal hover:bg-surface-muted"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                disabled={busyMenuId === menu.id}
                                onClick={() => handleRemoveFromSale(menu)}
                                className="min-h-[30px] rounded border border-red-200 bg-surface px-2.5 text-[11px] font-semibold text-signal-danger hover:bg-red-50 disabled:opacity-50"
                              >
                                {linkedStock ? 'Hentikan Jual' : 'Nonaktifkan'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      ) : null}

      {tab === 'history' ? (
        <section className="rounded-lg border border-border-subtle bg-surface overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-5 py-4">
            <h2 className="text-base font-bold text-abyssal">Riwayat Pemasukan &amp; Pengeluaran Stok</h2>
            {rangeBar}
          </div>
          {movementsInRange.length === 0 ? (
            <p className="p-8 text-center text-sm text-ink-muted">
              Belum ada mutasi stok pada rentang ini.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border-subtle bg-canvas text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    <th className="py-3 px-4">{t(lang, 'time')}</th>
                    <th className="py-3 px-4">Barang</th>
                    <th className="py-3 px-4">Jenis</th>
                    <th className="py-3 px-4 text-right">Jumlah</th>
                    <th className="py-3 px-4">Catatan</th>
                    <th className="py-3 px-4">Dicatat Oleh</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle text-xs">
                  {movementsInRange.slice(0, 300).map((movement) => {
                    const item = itemNameById.get(movement.itemId)
                    return (
                      <tr key={movement.id} className="hover:bg-canvas/60">
                        <td className="py-3 px-4 font-mono text-ink-muted tabular-nums whitespace-nowrap">
                          {formatDateTime(movement.createdAt)}
                        </td>
                        <td className="py-3 px-4 font-semibold text-abyssal">
                          {item?.name || '-'}
                        </td>
                        <td className="py-3 px-4">
                          <span className="rounded border border-border-subtle bg-canvas px-2 py-0.5 font-semibold text-abyssal">
                            {movement.saleReversal ? (movement.qty > 0 ? 'Pembatalan penjualan' : 'Pemulihan penjualan') : MOVE_LABEL[movement.type] || movement.type}
                          </span>
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono font-bold tabular-nums ${
                            movement.type === 'in' || (movement.type === 'adjustment' && movement.qty > 0)
                              ? 'text-signal-success'
                              : 'text-signal-danger'
                          }`}
                        >
                          {signedLabel(movement)} {item?.unit || ''}
                        </td>
                        <td className="py-3 px-4 text-ink-muted">{movement.note || '-'}</td>
                        <td className="py-3 px-4 text-ink-muted">
                          {movement.recordedByName || 'Staf Costa Gym'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {tab === 'report' ? (
        <section className="rounded-lg border border-border-subtle bg-surface overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-5 py-4">
            <div>
              <h2 className="text-base font-bold text-abyssal">Laporan Stok</h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Cetak atau simpan sebagai PDF sesuai rentang tanggal.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="min-h-[34px] rounded border border-border-subtle bg-surface px-3 text-xs font-semibold text-abyssal hover:bg-surface-muted"
              >
                Cetak / PDF
              </button>
              {rangeBar}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-border-subtle bg-canvas text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  <th className="py-3 px-4">Barang</th>
                  <th className="py-3 px-4 text-right">Awal</th>
                  <th className="py-3 px-4 text-right">Masuk</th>
                  <th className="py-3 px-4 text-right">Keluar</th>
                  <th className="py-3 px-4 text-right">Terjual</th>
                  <th className="py-3 px-4 text-right">Opname</th>
                  <th className="py-3 px-4 text-right">Akhir</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle text-xs">
                {report.map((row) => (
                  <tr key={row.id} className="hover:bg-canvas/60">
                    <td className="py-3 px-4">
                      <p className="font-semibold text-abyssal">{row.name}</p>
                      <p className="text-[11px] text-ink-muted">{row.unit}</p>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-ink-muted">
                      {formatQty(row.opening)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-signal-success">
                      +{formatQty(row.masuk)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-signal-danger">
                      -{formatQty(row.keluar)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-signal-danger">
                      -{formatQty(row.penjualan)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-ink-muted">
                      {row.opname > 0 ? '+' : ''}
                      {formatQty(row.opname)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-abyssal">
                      {formatQty(row.closing)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {moveTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label={t(lang, 'close')}
            onClick={savingMove ? undefined : () => setMoveTarget(null)}
            className="fixed inset-0 bg-abyssal/50 cursor-default"
          />
          <div
            role="dialog"
            aria-modal="true"
            className="relative z-10 w-full max-w-sm rounded-lg border border-border-subtle bg-surface p-5 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <div>
                <h3 className="text-base font-bold text-abyssal">
                  {moveType === 'in' ? 'Stok Masuk' : moveType === 'out' ? 'Stok Keluar' : 'Stok Opname'}
                </h3>
                <p className="text-xs text-ink-muted mt-0.5">{moveTarget.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setMoveTarget(null)}
                aria-label={t(lang, 'close')}
                className="min-h-[34px] min-w-[34px] rounded border border-border-subtle text-sm font-bold text-ink-muted"
              >
                ×
              </button>
            </div>

            <form onSubmit={handleSaveMove} className="space-y-3">
              <div>
                <label htmlFor={`${formId}-move-qty`} className="block text-xs font-semibold text-abyssal mb-1">
                  {moveType === 'opname' ? 'Stok Fisik Hasil Hitung' : 'Jumlah'}
                </label>
                <input
                  id={`${formId}-move-qty`}
                  type="number"
                  min={0}
                  step="any"
                  required
                  value={moveQty}
                  onChange={(e) => setMoveQty(e.target.value)}
                  className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 font-mono text-sm text-abyssal"
                />
              </div>

              <div>
                <label htmlFor={`${formId}-move-note`} className="block text-xs font-semibold text-abyssal mb-1">
                  Catatan
                </label>
                <input
                  id={`${formId}-move-note`}
                  type="text"
                  value={moveNote}
                  onChange={(e) => setMoveNote(e.target.value)}
                  placeholder={moveType === 'in' ? 'Belanja supplier...' : 'Rusak, hilang, koreksi...'}
                  className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setMoveTarget(null)}
                  className="min-h-[40px] rounded-md border border-border-subtle px-4 text-xs font-semibold text-abyssal"
                >
                  {t(lang, 'cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingMove}
                  className="min-h-[40px] rounded-md bg-brand-primary px-4 text-xs font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
                >
                  {savingMove ? t(lang, 'saving') : 'Simpan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {tab === 'report'
        ? createPortal(
            <div id="stock-report-print-sheet" className="hidden text-[11px] leading-snug text-black">
              {/* Kop Laporan Resmi */}
              <div className="text-center border-b-[3px] border-double border-black pb-2.5 mb-3">
                <p className="text-[18px] font-bold tracking-[0.18em] uppercase text-black">
                  COSTA GYM
                </p>
                <p className="text-[13px] font-bold uppercase tracking-[0.06em] text-black mt-0.5">
                  LAPORAN MUTASI DAN STOK BARANG
                </p>
                <p className="text-[10.5px] text-slate-700 mt-0.5 tabular-nums">
                  Periode:{' '}
                  <span className="font-bold text-black">
                    {formatDate(startKey)} s/d {formatDate(endKey)}
                  </span>
                </p>
              </div>

              {/* Metadata Dokumen */}
              <div className="flex items-center justify-between text-[10.5px] mb-3 pb-2 border-b border-slate-400">
                <p>
                  <span className="text-slate-700">Jumlah Barang: </span>
                  <span className="font-bold text-black tabular-nums">{report.length} item</span>
                </p>
                <p>
                  <span className="text-slate-700">Tanggal Cetak: </span>
                  <span className="font-bold text-black tabular-nums">
                    {formatDate(todayKey)}
                  </span>
                </p>
              </div>

              <table className="w-full text-left border-collapse border border-black text-[10.5px]">
                <thead>
                  <tr className="border-b-2 border-black bg-slate-100 uppercase text-[9.5px] font-bold text-black">
                    <th className="border-r border-slate-700 py-1.5 px-1.5 w-8 text-center">No</th>
                    <th className="border-r border-slate-700 py-1.5 px-2">Nama Barang</th>
                    <th className="border-r border-slate-700 py-1.5 px-2 text-right whitespace-nowrap">
                      Stok Awal
                    </th>
                    <th className="border-r border-slate-700 py-1.5 px-2 text-right whitespace-nowrap">
                      Masuk
                    </th>
                    <th className="border-r border-slate-700 py-1.5 px-2 text-right whitespace-nowrap">
                      Keluar
                    </th>
                    <th className="border-r border-slate-700 py-1.5 px-2 text-right whitespace-nowrap">
                      Terjual
                    </th>
                    <th className="border-r border-slate-700 py-1.5 px-2 text-right whitespace-nowrap">
                      Opname
                    </th>
                    <th className="py-1.5 px-2 text-right whitespace-nowrap">Stok Akhir</th>
                  </tr>
                </thead>
                <tbody>
                  {report.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-4 text-center text-slate-600">
                        Tidak ada data stok barang.
                      </td>
                    </tr>
                  ) : (
                    report.map((row, idx) => (
                      <tr key={row.id} className="border-b border-slate-300 break-inside-avoid">
                        <td className="border-r border-slate-300 py-1.5 px-1.5 text-center tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="border-r border-slate-300 py-1.5 px-2 font-semibold">
                          {row.name} <span className="font-normal text-slate-700">({row.unit})</span>
                        </td>
                        <td className="border-r border-slate-300 py-1.5 px-2 text-right tabular-nums">
                          {formatQty(row.opening)}
                        </td>
                        <td className="border-r border-slate-300 py-1.5 px-2 text-right tabular-nums">
                          {formatQty(row.masuk)}
                        </td>
                        <td className="border-r border-slate-300 py-1.5 px-2 text-right tabular-nums">
                          {formatQty(row.keluar)}
                        </td>
                        <td className="border-r border-slate-300 py-1.5 px-2 text-right tabular-nums">
                          {formatQty(row.penjualan)}
                        </td>
                        <td className="border-r border-slate-300 py-1.5 px-2 text-right tabular-nums">
                          {formatQty(row.opname)}
                        </td>
                        <td className="py-1.5 px-2 text-right font-bold tabular-nums">
                          {formatQty(row.closing)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>

              {/* Kolom Pengesahan & Footer Resmi */}
              <div className="mt-6 flex justify-end break-inside-avoid">
                <div className="w-56 text-center text-[10.5px]">
                  <p>Dicetak pada {formatDate(todayKey)}</p>
                  <p className="mt-1">Mengetahui,</p>
                  <div className="h-14" />
                  <p className="font-bold border-t border-black pt-1">Owner Costa Gym</p>
                </div>
              </div>
              <div className="mt-4 pt-1.5 border-t border-slate-400 text-[9px] text-slate-600 flex justify-between">
                <span>Dokumen Resmi · Sistem Operasional Costa Gym</span>
                <span>
                  Periode: {formatDate(startKey)} s/d {formatDate(endKey)}
                </span>
              </div>
            </div>,
            document.body
          )
        : null}

      {editingStockItem ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Tutup"
            onClick={savingEditStock ? undefined : () => setEditingStockItem(null)}
            className="fixed inset-0 bg-abyssal/50 cursor-default"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-stock-title"
            className="relative z-10 w-full max-w-md rounded-lg border border-border-subtle bg-surface p-5 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h3 id="edit-stock-title" className="text-base font-bold text-abyssal">
                Edit Barang Stok
              </h3>
              <button
                type="button"
                onClick={() => setEditingStockItem(null)}
                className="min-h-[34px] min-w-[34px] rounded border border-border-subtle text-sm font-bold text-ink-muted"
              >
                ×
              </button>
            </div>
            <form onSubmit={handleSaveEditStock} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-abyssal mb-1">Nama Barang</label>
                <input
                  type="text"
                  required
                  value={editingStockItem.name}
                  onChange={(e) =>
                    setEditingStockItem((p) => ({ ...p, name: e.target.value }))
                  }
                  className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-abyssal mb-1">Satuan</label>
                  <input
                    type="text"
                    value={editingStockItem.unit}
                    onChange={(e) =>
                      setEditingStockItem((p) => ({ ...p, unit: e.target.value }))
                    }
                    className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-abyssal mb-1">Stok Min.</label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={editingStockItem.minStock}
                    onChange={(e) =>
                      setEditingStockItem((p) => ({ ...p, minStock: e.target.value }))
                    }
                    className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 font-mono text-sm text-abyssal"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-abyssal mb-1">
                    Harga Jual (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={editingStockItem.sellPrice}
                    onChange={(e) =>
                      setEditingStockItem((p) => ({ ...p, sellPrice: e.target.value }))
                    }
                    className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 font-mono text-sm text-abyssal"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingStockItem(null)}
                  className="min-h-[40px] rounded-md border border-border-subtle px-4 text-xs font-semibold text-abyssal"
                >
                  {t(lang, 'cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingEditStock}
                  className="min-h-[40px] rounded-md bg-brand-primary px-4 text-xs font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
                >
                  {savingEditStock ? t(lang, 'saving') : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {showAddMenu ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Tutup"
            onClick={savingMenu ? undefined : () => setShowAddMenu(false)}
            className="fixed inset-0 bg-abyssal/50 cursor-default"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-menu-title"
            className="relative z-10 w-full max-w-md rounded-lg border border-border-subtle bg-surface p-5 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h3 id="add-menu-title" className="text-base font-bold text-abyssal">
                Tambah Menu Di Luar Stok
              </h3>
              <button
                type="button"
                onClick={() => setShowAddMenu(false)}
                className="min-h-[34px] min-w-[34px] rounded border border-border-subtle text-sm font-bold text-ink-muted"
              >
                ×
              </button>
            </div>
            <form onSubmit={handleAddExtraMenu} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-abyssal mb-1">Nama Menu</label>
                <input
                  type="text"
                  required
                  value={menuForm.name}
                  onChange={(e) => setMenuForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="Contoh: Sewa Handuk, Sewa Loker, Kopi Sachet"
                  className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-abyssal mb-1">Kategori</label>
                  <input
                    type="text"
                    value={menuForm.category}
                    onChange={(e) => setMenuForm((p) => ({ ...p, category: e.target.value }))}
                    placeholder="Minuman / Jasa / Lainnya"
                    className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-abyssal mb-1">
                    Harga Jual (Rp)
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={menuForm.price}
                    onChange={(e) => setMenuForm((p) => ({ ...p, price: e.target.value }))}
                    className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 font-mono text-sm text-abyssal"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddMenu(false)}
                  className="min-h-[40px] rounded-md border border-border-subtle px-4 text-xs font-semibold text-abyssal"
                >
                  {t(lang, 'cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingMenu}
                  className="min-h-[40px] rounded-md bg-brand-primary px-4 text-xs font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
                >
                  {savingMenu ? t(lang, 'saving') : 'Tambah Menu'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {editingMenuItem ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Tutup"
            onClick={savingMenu ? undefined : () => setEditingMenuItem(null)}
            className="fixed inset-0 bg-abyssal/50 cursor-default"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-menu-title"
            className="relative z-10 w-full max-w-md rounded-lg border border-border-subtle bg-surface p-5 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h3 id="edit-menu-title" className="text-base font-bold text-abyssal">
                Edit Produk Jualan
              </h3>
              <button
                type="button"
                onClick={() => setEditingMenuItem(null)}
                className="min-h-[34px] min-w-[34px] rounded border border-border-subtle text-sm font-bold text-ink-muted"
              >
                ×
              </button>
            </div>
            <form onSubmit={handleSaveEditMenu} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-abyssal mb-1">Nama Produk</label>
                <input
                  type="text"
                  required
                  value={editingMenuItem.name}
                  onChange={(e) =>
                    setEditingMenuItem((p) => ({ ...p, name: e.target.value }))
                  }
                  className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-abyssal mb-1">Kategori</label>
                  <input
                    type="text"
                    value={editingMenuItem.category}
                    onChange={(e) =>
                      setEditingMenuItem((p) => ({ ...p, category: e.target.value }))
                    }
                    className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-abyssal mb-1">
                    Harga Jual (Rp)
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={editingMenuItem.price}
                    onChange={(e) =>
                      setEditingMenuItem((p) => ({ ...p, price: e.target.value }))
                    }
                    className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 font-mono text-sm text-abyssal"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingMenuItem(null)}
                  className="min-h-[40px] rounded-md border border-border-subtle px-4 text-xs font-semibold text-abyssal"
                >
                  {t(lang, 'cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingMenu}
                  className="min-h-[40px] rounded-md bg-brand-primary px-4 text-xs font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
                >
                  {savingMenu ? t(lang, 'saving') : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      <DeleteOrRequestModal
        item={deleteTarget}
        profile={profile}
        onClose={() => setDeleteTarget(null)}
        onSuccess={async (msg) => {
          setStatusMessage(msg)
          await onRefresh()
        }}
      />
    </div>
  )
}
