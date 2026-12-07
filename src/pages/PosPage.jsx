import { useId, useMemo, useState } from 'react'
import { DeleteOrRequestModal } from '../components/DeleteOrRequestModal'
import { QrisProofUpload } from '../components/QrisProofUpload'
import { TransactionHistoryPrintSheet } from '../components/TransactionHistoryPrintSheet'
import { TransactionProofModal } from '../components/TransactionProofModal'
import { normalizeTransactionsForPrint } from '../utils/printHelpers'
import { canDirectDeleteHistory } from '../repositories/authRepo'
import { cashierExpenseRepo } from '../repositories/cashierExpenseRepo'
import { posRepo } from '../repositories/posRepo'
import { formatDateTime, formatRupiah, getLocalDateKey } from '../utils/formatters'
import { t } from '../utils/i18n'
import { useHistoryBack } from '../utils/useHistoryBack'
import { useTodayKey } from '../utils/useTodayKey'

export function PosPage({
  lang = 'id',
  profile,
  catalog = [],
  inventoryItems = [],
  transactions = [],
  cashierExpenses = [],
  onRefresh,
  onPreviewReceipt,
  onOpenSavedReceipt,
}) {
  const formId = useId()
  const [selectedCategory, setSelectedCategory] = useState('all')
  const [showAddMenu, setShowAddMenu] = useState(false)
  const [manageMenu, setManageMenu] = useState(false)
  const [editingMenuItem, setEditingMenuItem] = useState(null)
  const [menuForm, setMenuForm] = useState({ name: '', category: 'Minuman', price: '' })
  const [savingMenu, setSavingMenu] = useState(false)
  const [menuActionId, setMenuActionId] = useState(null)

  const [cart, setCart] = useState([])
  const [customerName, setCustomerName] = useState('')
  const [discountInput, setDiscountInput] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('Tunai')
  const [qrisProofWebp, setQrisProofWebp] = useState(null)

  const [activeTxProofModal, setActiveTxProofModal] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [showExpenseForm, setShowExpenseForm] = useState(false)
  const [expenseForm, setExpenseForm] = useState({ title: '', amount: '', paymentMethod: 'Tunai', notes: '' })
  const [savingExpense, setSavingExpense] = useState(false)
  const [showAllTransactions, setShowAllTransactions] = useState(false)
  const [txSearch, setTxSearch] = useState('')
  const [txStartDate, setTxStartDate] = useState('')
  const [txEndDate, setTxEndDate] = useState('')
  const [printTxJob, setPrintTxJob] = useState(null)

  const filteredTransactions = useMemo(() => {
    const q = txSearch.trim().toLowerCase()
    const [rangeStart, rangeEnd] =
      txStartDate && txEndDate && txStartDate > txEndDate
        ? [txEndDate, txStartDate]
        : [txStartDate, txEndDate]
    return transactions.filter((tx) => {
      const dateKey = getLocalDateKey(tx.createdAt)
      if (rangeStart && dateKey < rangeStart) return false
      if (rangeEnd && dateKey > rangeEnd) return false
      if (!q) return true
      return (
        (tx.customerName || '').toLowerCase().includes(q) ||
        (tx.receiptNo || '').toLowerCase().includes(q) ||
        (tx.recordedByName || '').toLowerCase().includes(q) ||
        (tx.category || '').toLowerCase().includes(q)
      )
    })
  }, [transactions, txSearch, txStartDate, txEndDate])

  const printableTxRows = useMemo(
    () => normalizeTransactionsForPrint(filteredTransactions),
    [filteredTransactions]
  )

  const todayKey = useTodayKey()
  const [deletingExpenseId, setDeletingExpenseId] = useState(null)
  const todayExpenses = useMemo(
    () => cashierExpenses.filter((e) => getLocalDateKey(e.createdAt) === todayKey).slice(0, 5),
    [cashierExpenses, todayKey]
  )

  useHistoryBack(showAddMenu, () => setShowAddMenu(false), 'pos-add-menu')
  useHistoryBack(Boolean(editingMenuItem), () => setEditingMenuItem(null), 'pos-edit-menu')
  useHistoryBack(Boolean(deleteTarget), () => setDeleteTarget(null), 'pos-delete')
  useHistoryBack(showExpenseForm, () => setShowExpenseForm(false), 'pos-expense')
  const [statusMessage, setStatusMessage] = useState('')
  const [error, setError] = useState('')

  const categories = useMemo(() => {
    const unique = Array.from(new Set(catalog.map((i) => i.category).filter(Boolean)))
    return ['all', ...unique]
  }, [catalog])

  const visibleCatalog = useMemo(() => {
    if (selectedCategory === 'all') return catalog
    return catalog.filter((item) => item.category === selectedCategory)
  }, [catalog, selectedCategory])

  const resolvedCart = useMemo(() => {
    const byId = new Map(catalog.map((item) => [item.id, item]))
    return cart
      .map((entry) => {
        const liveItem = byId.get(entry.id)
        if (!liveItem) return null
        return {
          id: liveItem.id,
          name: liveItem.name,
          price: liveItem.price,
          qty: entry.qty,
        }
      })
      .filter(Boolean)
  }, [cart, catalog])

  const stockByPosItem = useMemo(() => {
    const map = new Map()
    inventoryItems.forEach((item) => {
      if (item.posItemId && item.isActive) map.set(item.posItemId, item)
    })
    return map
  }, [inventoryItems])
  const stockLinkedIds = useMemo(
    () => new Set(inventoryItems.filter((item) => item.posItemId).map((item) => item.posItemId)),
    [inventoryItems]
  )
  const stockFor = (id) => stockByPosItem.get(id)?.stock

  const cartTotal = useMemo(
    () => resolvedCart.reduce((sum, item) => sum + item.price * item.qty, 0),
    [resolvedCart]
  )
  const discountAmount = Math.min(
    cartTotal,
    Math.max(0, Math.round(Number(discountInput) || 0))
  )
  const finalCartTotal = Math.max(0, cartTotal - discountAmount)

  const addToCart = (item) => {
    const stock = stockFor(item.id)
    const currentQty = cart.find((c) => c.id === item.id)?.qty || 0
    if (stock !== undefined && currentQty + 1 > stock) {
      setError(
        stock <= 0 ? `Stok ${item.name} habis.` : `Stok ${item.name} hanya ${stock}.`
      )
      return
    }
    setError('')
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.id === item.id)
      if (idx >= 0) {
        return prev.map((c, i) => (i === idx ? { ...c, qty: c.qty + 1 } : c))
      }
      return [...prev, { id: item.id, qty: 1 }]
    })
  }

  const updateCartQty = (id, delta) => {
    const stock = stockFor(id)
    const currentQty = cart.find((c) => c.id === id)?.qty || 0
    if (delta > 0 && stock !== undefined && currentQty + delta > stock) {
      setError(`Stok hanya ${stock}.`)
      return
    }
    setError('')
    setCart((prev) =>
      prev
        .map((c) => (c.id === id ? { ...c, qty: c.qty + delta } : c))
        .filter((c) => c.qty > 0)
    )
  }

  const handleSaveMenu = async (e) => {
    e.preventDefault()
    if (!menuForm.name.trim()) return
    setSavingMenu(true)
    setError('')
    setStatusMessage('')
    try {
      await posRepo.addCatalogItem({
        name: menuForm.name.trim(),
        category: menuForm.category.trim() || 'Minuman',
        price: Math.max(0, Math.round(Number(menuForm.price) || 0)),
      })
      setMenuForm({ name: '', category: 'Minuman', price: '' })
      setShowAddMenu(false)
      setStatusMessage('Menu baru ditambahkan.')
      await onRefresh()
    } catch (err) {
      setError(err.message || 'Gagal menyimpan item kasir.')
    } finally {
      setSavingMenu(false)
    }
  }

  const handleUpdateMenu = async (e) => {
    e.preventDefault()
    if (!editingMenuItem || !editingMenuItem.name.trim()) return
    setSavingMenu(true)
    setError('')
    setStatusMessage('')
    try {
      await posRepo.updateCatalogItem({
        id: editingMenuItem.id,
        name: editingMenuItem.name.trim(),
        category: editingMenuItem.category.trim() || 'Minuman',
        price: Math.max(0, Math.round(Number(editingMenuItem.price) || 0)),
      })
      setEditingMenuItem(null)
      setStatusMessage('Menu kasir diperbarui.')
      await onRefresh()
    } catch (err) {
      setError(err.message || 'Gagal memperbarui item kasir.')
    } finally {
      setSavingMenu(false)
    }
  }

  const handleDeactivateMenuItem = async (item) => {
    if (stockLinkedIds.has(item.id)) {
      setError(`Menu "${item.name}" terhubung ke stok. Nonaktifkan dari tab Stok.`)
      return
    }
    setMenuActionId(item.id)
    setError('')
    setStatusMessage('')
    try {
      await posRepo.deactivateCatalogItem(item.id)
      setCart((prev) => prev.filter((c) => c.id !== item.id))
      if (editingMenuItem?.id === item.id) {
        setEditingMenuItem(null)
      }
      setStatusMessage(`Menu "${item.name}" dinonaktifkan.`)
      await onRefresh()
    } catch (err) {
      setError(err.message || 'Gagal menonaktifkan menu.')
    } finally {
      setMenuActionId(null)
    }
  }

  const handleSaveExpense = async (e) => {
    e.preventDefault()
    if (!expenseForm.title.trim() || Number(expenseForm.amount) <= 0) return
    setSavingExpense(true)
    setError('')
    setStatusMessage('')
    try {
      await cashierExpenseRepo.create(expenseForm)
      setExpenseForm({ title: '', amount: '', paymentMethod: 'Tunai', notes: '' })
      setShowExpenseForm(false)
      setStatusMessage('Pengeluaran kasir tersimpan.')
      await onRefresh()
    } catch (err) {
      setError(err.message || 'Gagal menyimpan pengeluaran kasir.')
    } finally {
      setSavingExpense(false)
    }
  }

  const handleCheckout = (e) => {
    e.preventDefault()
    if (resolvedCart.length === 0) return
    setStatusMessage('')
    const previewItems = resolvedCart.map((c) => ({ name: c.name, qty: c.qty, price: c.price }))
    const saleItems = resolvedCart.map((c) => ({ id: c.id, qty: c.qty }))
    const customerSnapshot = customerName.trim() || 'Pelanggan Kasir'
    const discount = Math.min(cartTotal, Math.max(0, Math.round(Number(discountInput) || 0)))
    const finalTotal = Math.max(0, cartTotal - discount)

    onPreviewReceipt({
      draftTransaction: {
        receiptNo: '',
        category: 'Belanja',
        customerName: customerSnapshot,
        paymentMethod,
        discountAmount: discount,
        totalAmount: finalTotal,
        items: previewItems,
      },
      onConfirm: async (requestId) => {
        const tx = await posRepo.createSale({
          requestId,
          customerName: customerSnapshot,
          paymentMethod,
          qrisProofWebp: ['QRIS', 'Transfer'].includes(paymentMethod) ? qrisProofWebp : null,
          items: saleItems,
          discountAmount: discount,
        })
        setCart([])
        setCustomerName('')
        setDiscountInput('')
        setPaymentMethod('Tunai')
        setQrisProofWebp(null)
        await onRefresh()
        return { transaction: tx }
      },
    })
  }

  const handleDeleteExpense = async (expense) => {
    if (!expense?.id || deletingExpenseId) return
    if (!window.confirm(`Hapus pengeluaran "${expense.title}" (${formatRupiah(expense.amount)})?`)) {
      return
    }
    setDeletingExpenseId(expense.id)
    setError('')
    setStatusMessage('')
    try {
      await cashierExpenseRepo.remove(expense.id, 'Hapus pengeluaran kasir')
      setStatusMessage(`Pengeluaran "${expense.title}" dihapus.`)
      await onRefresh()
    } catch (err) {
      setError(err.message || 'Gagal menghapus pengeluaran kasir.')
    } finally {
      setDeletingExpenseId(null)
    }
  }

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

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Left Catalog */}
        <section className="xl:col-span-7 rounded-lg border border-border-subtle bg-surface p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-bold text-abyssal">{t(lang, 'menuList')}</h2>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setManageMenu((prev) => !prev)
                  setEditingMenuItem(null)
                }}
                className={`min-h-[38px] rounded-md border px-3 text-xs font-semibold transition-colors ${
                  manageMenu
                    ? 'border-brand-primary bg-brand-tint text-brand-primary-hover'
                    : 'border-border-subtle bg-canvas text-abyssal hover:bg-surface-muted'
                }`}
              >
                {manageMenu ? 'Selesai Kelola' : 'Kelola Menu'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowAddMenu((prev) => !prev)
                  setEditingMenuItem(null)
                }}
                className="min-h-[38px] rounded-md border border-border-subtle bg-canvas px-3 text-xs font-semibold text-abyssal hover:bg-surface-muted"
              >
                {showAddMenu ? t(lang, 'cancel') : `+ ${t(lang, 'addMenu')}`}
              </button>
            </div>
          </div>

          {showAddMenu ? (
            <form
              onSubmit={handleSaveMenu}
              className="rounded-md border border-border-subtle bg-canvas p-4 grid grid-cols-1 sm:grid-cols-3 gap-3"
            >
              <div>
                <label htmlFor={`${formId}-iname`} className="block text-xs font-semibold text-abyssal mb-1">
                  {t(lang, 'itemName')}
                </label>
                <input
                  id={`${formId}-iname`}
                  type="text"
                  required
                  value={menuForm.name}
                  onChange={(e) => setMenuForm((p) => ({ ...p, name: e.target.value }))}
                  className="w-full min-h-[38px] rounded border border-border-subtle bg-white px-3 text-sm text-abyssal"
                />
              </div>
              <div>
                <label htmlFor={`${formId}-icat`} className="block text-xs font-semibold text-abyssal mb-1">
                  {t(lang, 'category')}
                </label>
                <input
                  id={`${formId}-icat`}
                  type="text"
                  value={menuForm.category}
                  onChange={(e) => setMenuForm((p) => ({ ...p, category: e.target.value }))}
                  className="w-full min-h-[38px] rounded border border-border-subtle bg-white px-3 text-sm text-abyssal"
                />
              </div>
              <div>
                <label htmlFor={`${formId}-iprice`} className="block text-xs font-semibold text-abyssal mb-1">
                  {t(lang, 'priceRp')}
                </label>
                <input
                  id={`${formId}-iprice`}
                  type="number"
                  min={0}
                  required
                  value={menuForm.price}
                  onChange={(e) => setMenuForm((p) => ({ ...p, price: e.target.value }))}
                  className="w-full min-h-[38px] rounded border border-border-subtle bg-white px-3 font-mono text-sm text-abyssal"
                />
              </div>
              <div className="sm:col-span-3 flex justify-end">
                <button
                  type="submit"
                  disabled={savingMenu}
                  className="min-h-[38px] rounded-md bg-brand-primary px-4 text-xs font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
                >
                  {savingMenu ? t(lang, 'saving') : t(lang, 'saveMenu')}
                </button>
              </div>
            </form>
          ) : null}

          {editingMenuItem ? (
            <form
              onSubmit={handleUpdateMenu}
              className="rounded-md border border-brand-border bg-brand-tint/40 p-4 grid grid-cols-1 sm:grid-cols-3 gap-3"
            >
              <div>
                <label htmlFor={`${formId}-ename`} className="block text-xs font-semibold text-abyssal mb-1">
                  {t(lang, 'itemName')}
                </label>
                <input
                  id={`${formId}-ename`}
                  type="text"
                  required
                  value={editingMenuItem.name}
                  onChange={(e) => setEditingMenuItem((p) => ({ ...p, name: e.target.value }))}
                  className="w-full min-h-[38px] rounded border border-border-subtle bg-white px-3 text-sm text-abyssal"
                />
              </div>
              <div>
                <label htmlFor={`${formId}-ecat`} className="block text-xs font-semibold text-abyssal mb-1">
                  {t(lang, 'category')}
                </label>
                <input
                  id={`${formId}-ecat`}
                  type="text"
                  value={editingMenuItem.category}
                  onChange={(e) => setEditingMenuItem((p) => ({ ...p, category: e.target.value }))}
                  className="w-full min-h-[38px] rounded border border-border-subtle bg-white px-3 text-sm text-abyssal"
                />
              </div>
              <div>
                <label htmlFor={`${formId}-eprice`} className="block text-xs font-semibold text-abyssal mb-1">
                  {t(lang, 'priceRp')}
                </label>
                <input
                  id={`${formId}-eprice`}
                  type="number"
                  min={0}
                  required
                  value={editingMenuItem.price}
                  onChange={(e) => setEditingMenuItem((p) => ({ ...p, price: e.target.value }))}
                  className="w-full min-h-[38px] rounded border border-border-subtle bg-white px-3 font-mono text-sm text-abyssal"
                />
              </div>
              <div className="sm:col-span-3 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={savingMenu}
                  onClick={() => setEditingMenuItem(null)}
                  className="min-h-[38px] rounded-md border border-border-subtle bg-surface px-3.5 text-xs font-semibold text-abyssal hover:bg-surface-muted"
                >
                  {t(lang, 'cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingMenu}
                  className="min-h-[38px] rounded-md bg-brand-primary px-4 text-xs font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
                >
                  {savingMenu ? t(lang, 'saving') : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          ) : null}

          <div className="flex flex-wrap gap-1.5">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`min-h-[34px] rounded px-3 text-xs font-semibold ${
                  selectedCategory === cat
                    ? 'bg-abyssal text-white'
                    : 'bg-canvas text-ink-muted hover:text-abyssal'
                }`}
              >
                {cat === 'all' ? t(lang, 'all') : cat}
              </button>
            ))}
          </div>

          {visibleCatalog.length === 0 ? (
            <p className="py-10 text-center text-sm text-ink-muted">{t(lang, 'emptyCatalog')}</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {visibleCatalog.map((item) =>
                manageMenu ? (
                  <div
                    key={item.id}
                    className="rounded-md border border-border-subtle bg-canvas p-3.5 flex flex-col justify-between gap-2.5 min-h-[112px]"
                  >
                    <div>
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                        {item.category}
                      </span>
                      <p className="text-sm font-bold text-abyssal leading-snug mt-0.5">
                        {item.name}
                      </p>
                      <p className="font-mono text-xs font-bold text-brand-primary-hover tabular-nums mt-1">
                        {formatRupiah(item.price)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 pt-1">
                      {stockLinkedIds.has(item.id) ? (
                        <span className="flex-1 min-h-[30px] rounded border border-border-subtle bg-canvas px-2 text-[11px] font-semibold text-ink-muted inline-flex items-center justify-center text-center">
                          Kelola di Stok
                        </span>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setShowAddMenu(false)
                              setEditingMenuItem({
                                id: item.id,
                                name: item.name,
                                category: item.category || 'Minuman',
                                price: String(item.price),
                              })
                            }}
                            className="flex-1 min-h-[30px] rounded border border-border-subtle bg-surface px-2 text-[11px] font-semibold text-abyssal hover:bg-surface-muted"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={menuActionId === item.id}
                            onClick={() => handleDeactivateMenuItem(item)}
                            className="flex-1 min-h-[30px] rounded border border-red-200 bg-surface px-2 text-[11px] font-semibold text-signal-danger hover:bg-red-50 disabled:opacity-60"
                          >
                            {menuActionId === item.id ? '...' : 'Nonaktifkan'}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ) : (
                  <button
                    key={item.id}
                    type="button"
                    disabled={stockFor(item.id) !== undefined && stockFor(item.id) <= 0}
                    onClick={() => addToCart(item)}
                    className="rounded-md border border-border-subtle bg-canvas p-3.5 text-left hover:border-brand-primary hover:bg-brand-tint transition-colors flex flex-col justify-between gap-2 min-h-[92px] disabled:cursor-not-allowed disabled:opacity-55"
                  >
                    <div>
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                        {item.category}
                      </span>
                      <p className="text-sm font-bold text-abyssal leading-snug mt-0.5">
                        {item.name}
                      </p>
                    </div>
                    <div>
                      <p className="font-mono text-xs font-bold text-brand-primary-hover tabular-nums">
                        {formatRupiah(item.price)}
                      </p>
                      {stockFor(item.id) !== undefined ? (
                        <p
                          className={`font-mono text-[10px] tabular-nums ${
                            stockFor(item.id) <= 0 ? 'text-signal-danger' : 'text-ink-muted'
                          }`}
                        >
                          Stok: {stockFor(item.id)}
                        </p>
                      ) : null}
                    </div>
                  </button>
                )
              )}
            </div>
          )}
        </section>

        {/* Right Cart */}
        <section className="xl:col-span-5 rounded-lg border border-border-subtle bg-surface p-5 h-fit space-y-4">
          <div className="flex items-center justify-between border-b border-border-subtle pb-3">
            <h2 className="text-base font-bold text-abyssal">{t(lang, 'cart')}</h2>
            <span className="font-mono text-xs font-semibold text-ink-muted tabular-nums">
              {resolvedCart.reduce((s, c) => s + c.qty, 0)} item
            </span>
          </div>

          {resolvedCart.length === 0 ? (
            <p className="py-8 text-center text-xs text-ink-muted">{t(lang, 'emptyCart')}</p>
          ) : (
            <ul className="divide-y divide-border-subtle">
              {resolvedCart.map((item) => (
                <li key={item.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-abyssal truncate">{item.name}</p>
                    <p className="font-mono text-xs text-ink-muted tabular-nums">
                      {formatRupiah(item.price)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => updateCartQty(item.id, -1)}
                      aria-label={`Kurangi ${item.name}`}
                      className="h-8 w-8 rounded border border-border-subtle bg-canvas text-xs font-bold text-abyssal hover:bg-surface-muted"
                    >
                      -
                    </button>
                    <span className="w-7 text-center font-mono text-xs font-bold text-abyssal tabular-nums">
                      {item.qty}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateCartQty(item.id, 1)}
                      aria-label={`Tambah ${item.name}`}
                      className="h-8 w-8 rounded border border-border-subtle bg-canvas text-xs font-bold text-abyssal hover:bg-surface-muted"
                    >
                      +
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <form onSubmit={handleCheckout} className="space-y-3 pt-2 border-t border-border-subtle">
            <div>
              <label htmlFor={`${formId}-cust`} className="block text-xs font-semibold text-abyssal mb-1">
                {t(lang, 'customerOptional')}
              </label>
              <input
                id={`${formId}-cust`}
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Pelanggan Kasir"
                className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
              />
            </div>

            <div>
              <label htmlFor={`${formId}-cpay`} className="block text-xs font-semibold text-abyssal mb-1">
                {t(lang, 'paymentMethod')}
              </label>
              <select
                id={`${formId}-cpay`}
                value={paymentMethod}
                onChange={(e) => {
                  setPaymentMethod(e.target.value)
                  if (!['QRIS', 'Transfer'].includes(e.target.value)) setQrisProofWebp(null)
                }}
                className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
              >
                <option value="Tunai">{t(lang, 'cash')}</option>
                <option value="QRIS">QRIS</option>
                <option value="Transfer">Transfer</option>
              </select>
            </div>

            {['QRIS', 'Transfer'].includes(paymentMethod) ? (
              <QrisProofUpload
                label={t(lang, 'uploadQrisPhoto')}
                value={qrisProofWebp}
                onChange={setQrisProofWebp}
                lang={lang}
                idPrefix="pos-qris"
              />
            ) : null}

            <div>
              <label htmlFor={`${formId}-discount`} className="block text-xs font-semibold text-abyssal mb-1">
                Diskon (Rp)
              </label>
              <input
                id={`${formId}-discount`}
                type="number"
                min={0}
                step={1}
                value={discountInput}
                onChange={(e) => setDiscountInput(e.target.value.replace(/[^\d]/g, ''))}
                placeholder="0"
                className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 font-mono text-sm text-abyssal"
              />
            </div>

            <div className="flex items-center justify-between rounded-md border border-border-subtle bg-canvas px-4 py-3">
              <span className="text-xs font-semibold text-ink-muted">{t(lang, 'total')}</span>
              <div className="text-right">
                {discountAmount > 0 ? (
                  <p className="font-mono text-[11px] text-emerald-700 tabular-nums">
                    Diskon -{formatRupiah(discountAmount)}
                  </p>
                ) : null}
                <span className="font-mono text-lg font-extrabold text-abyssal tabular-nums">
                  {formatRupiah(finalCartTotal)}
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={resolvedCart.length === 0}
              className="w-full min-h-[44px] rounded-md bg-brand-primary px-4 text-sm font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-50"
            >
              {t(lang, 'receipt')} &amp; {t(lang, 'save')}
            </button>
          </form>
        </section>
      </div>

      {/* Cashier Expenses */}
      <section className="rounded-lg border border-border-subtle bg-surface p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-abyssal">Pengeluaran Kasir</h2>
            <p className="mt-1 text-xs text-ink-muted">
              Pembelian keperluan gym. Pengeluaran tunai mengurangi kas shift. Terpisah dari pengeluaran di dashboard.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowExpenseForm((prev) => !prev)}
            className="min-h-[38px] rounded-md border border-border-subtle bg-canvas px-3 text-xs font-semibold text-abyssal hover:bg-surface-muted"
          >
            {showExpenseForm ? t(lang, 'cancel') : '+ Catat Pengeluaran'}
          </button>
        </div>

        {showExpenseForm ? (
          <form onSubmit={handleSaveExpense} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="sm:col-span-2">
              <label htmlFor={`${formId}-exp-title`} className="block text-xs font-semibold text-abyssal mb-1">
                Keterangan
              </label>
              <input
                id={`${formId}-exp-title`}
                required
                value={expenseForm.title}
                onChange={(e) => setExpenseForm((p) => ({ ...p, title: e.target.value }))}
                placeholder="Contoh: Beli air minum"
                className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
              />
            </div>
            <div>
              <label htmlFor={`${formId}-exp-amount`} className="block text-xs font-semibold text-abyssal mb-1">
                Nominal (Rp)
              </label>
              <input
                id={`${formId}-exp-amount`}
                type="number"
                min={1}
                step={1}
                required
                value={expenseForm.amount}
                onChange={(e) => setExpenseForm((p) => ({ ...p, amount: e.target.value }))}
                className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 font-mono text-sm text-abyssal"
              />
            </div>
            <div>
              <label htmlFor={`${formId}-exp-pay`} className="block text-xs font-semibold text-abyssal mb-1">
                Metode
              </label>
              <select
                id={`${formId}-exp-pay`}
                value={expenseForm.paymentMethod}
                onChange={(e) => setExpenseForm((p) => ({ ...p, paymentMethod: e.target.value }))}
                className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
              >
                <option value="Tunai">{t(lang, 'cash')}</option>
                <option value="QRIS">QRIS</option>
                <option value="Transfer">Transfer</option>
              </select>
            </div>
            <div className="sm:col-span-3">
              <label htmlFor={`${formId}-exp-notes`} className="block text-xs font-semibold text-abyssal mb-1">
                Catatan (opsional)
              </label>
              <input
                id={`${formId}-exp-notes`}
                value={expenseForm.notes}
                onChange={(e) => setExpenseForm((p) => ({ ...p, notes: e.target.value }))}
                className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
              />
            </div>
            <div className="flex items-end">
              <button
                disabled={savingExpense}
                className="w-full min-h-[40px] rounded-md bg-brand-primary px-4 text-sm font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
              >
                {savingExpense ? t(lang, 'saving') : t(lang, 'save')}
              </button>
            </div>
          </form>
        ) : null}

        {todayExpenses.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border-subtle text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  <th className="py-2 pr-4">Keterangan</th>
                  <th className="py-2 pr-4">Metode</th>
                  <th className="py-2 pr-4">Dicatat</th>
                  <th className="py-2 text-right">Nominal</th>
                  <th className="py-2 pl-3 text-right">{t(lang, 'actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {todayExpenses.map((e) => {
                  const canDeleteExpense = canDirectDeleteHistory(profile, e.createdAt)
                  return (
                    <tr key={e.id}>
                      <td className="py-2 pr-4 font-semibold text-abyssal">
                        {e.title}
                        {e.notes ? <span className="ml-1 font-normal text-ink-muted">({e.notes})</span> : null}
                      </td>
                      <td className="py-2 pr-4 text-ink-muted">{e.paymentMethod}</td>
                      <td className="py-2 pr-4 font-mono text-ink-muted">{e.recordedByName || '-'}</td>
                      <td className="py-2 text-right font-mono font-bold text-abyssal">{formatRupiah(e.amount)}</td>
                      <td className="py-2 pl-3 text-right whitespace-nowrap">
                        {canDeleteExpense ? (
                          <button
                            type="button"
                            disabled={deletingExpenseId === e.id}
                            onClick={() => handleDeleteExpense(e)}
                            className="min-h-[28px] rounded border border-red-200 bg-surface px-2 text-[11px] font-semibold text-signal-danger hover:bg-red-50 disabled:opacity-60"
                          >
                            {deletingExpenseId === e.id ? '...' : t(lang, 'deleteBtn')}
                          </button>
                        ) : (
                          <span className="text-[10px] text-ink-muted">Terkunci</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      {/* Transaction History */}
      <section className="rounded-lg border border-border-subtle bg-surface overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-5 py-4">
          <h2 className="text-base font-bold text-abyssal">
            {t(lang, 'txHistory')} ({filteredTransactions.length})
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              aria-label="Cari nama pelanggan atau no. struk"
              value={txSearch}
              onChange={(e) => setTxSearch(e.target.value)}
              placeholder="Cari nama, no. struk, atau staf..."
              className="w-full sm:w-56 min-h-[38px] rounded-md border border-border-subtle bg-canvas px-3 text-xs text-abyssal"
            />
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                aria-label="Dari tanggal transaksi"
                value={txStartDate}
                onChange={(e) => setTxStartDate(e.target.value)}
                className="min-h-[38px] rounded-md border border-border-subtle bg-canvas px-2.5 font-mono text-xs text-abyssal"
              />
              <span className="text-xs text-ink-muted">–</span>
              <input
                type="date"
                aria-label="Sampai tanggal transaksi"
                value={txEndDate}
                onChange={(e) => setTxEndDate(e.target.value)}
                className="min-h-[38px] rounded-md border border-border-subtle bg-canvas px-2.5 font-mono text-xs text-abyssal"
              />
            </div>
            {txSearch || txStartDate || txEndDate ? (
              <button
                type="button"
                onClick={() => {
                  setTxSearch('')
                  setTxStartDate('')
                  setTxEndDate('')
                }}
                className="min-h-[38px] rounded-md border border-border-subtle bg-surface px-3 text-xs font-semibold text-ink-muted hover:text-abyssal"
              >
                Reset
              </button>
            ) : null}
            <button
              type="button"
              disabled={filteredTransactions.length === 0}
              onClick={() => setPrintTxJob({ printedAt: new Date().toISOString() })}
              className="min-h-[38px] rounded-md bg-abyssal px-3 text-xs font-semibold text-white hover:bg-abyssal/90 disabled:opacity-50"
            >
              Cetak / PDF
            </button>
          </div>
        </div>

        {filteredTransactions.length === 0 ? (
          <p className="p-8 text-center text-sm text-ink-muted">{t(lang, 'noTransactionsYet')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-border-subtle bg-canvas text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  <th className="py-3 px-4">{t(lang, 'receiptNo')}</th>
                  <th className="py-3 px-4">{t(lang, 'time')}</th>
                  <th className="py-3 px-4">{t(lang, 'customer')}</th>
                  <th className="py-3 px-4">{t(lang, 'category')}</th>
                  <th className="py-3 px-4">{t(lang, 'pay')}</th>
                  <th className="py-3 px-4">Dicatat Oleh</th>
                  <th className="py-3 px-4 text-right">{t(lang, 'total')}</th>
                  <th className="py-3 px-4 text-right">{t(lang, 'actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle text-xs">
                {(showAllTransactions
                  ? filteredTransactions
                  : filteredTransactions.slice(0, 60)
                ).map((tx) => (
                  <tr key={tx.id} className="hover:bg-canvas/60">
                    <td className="py-3 px-4 font-mono font-semibold text-abyssal whitespace-nowrap">
                      {tx.receiptNo}
                    </td>
                    <td className="py-3 px-4 font-mono text-ink-muted tabular-nums whitespace-nowrap">
                      {formatDateTime(tx.createdAt)}
                    </td>
                    <td className="py-3 px-4 font-semibold text-abyssal">{tx.customerName}</td>
                    <td className="py-3 px-4">{tx.category}</td>
                    <td className="py-3 px-4">
                      <span className="rounded border border-border-subtle bg-canvas px-2 py-0.5 font-semibold text-abyssal">
                        {tx.paymentMethod}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-ink-muted">
                      {tx.recordedByName || 'Staf Costa Gym'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-abyssal tabular-nums whitespace-nowrap">
                      <div>{formatRupiah(tx.totalAmount)}</div>
                      {Number(tx.discountAmount || 0) > 0 ? (
                        <span className="mt-1 inline-block rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                          Diskon -{formatRupiah(tx.discountAmount)}
                        </span>
                      ) : null}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {['QRIS', 'Transfer'].includes(tx.paymentMethod) ? (
                          <button
                            type="button"
                             onClick={() => setActiveTxProofModal(tx)}
                            className={`min-h-[30px] rounded px-2.5 text-[11px] font-semibold ${
                              tx.qrisProofUrl
                                ? 'border border-brand-border bg-brand-tint text-brand-primary-hover'
                                : 'border border-border-subtle bg-surface text-abyssal hover:bg-surface-muted'
                            }`}
                          >
                            {tx.qrisProofUrl ? 'Bukti' : t(lang, 'uploadProof')}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => onOpenSavedReceipt(tx)}
                          className="min-h-[30px] rounded border border-border-subtle bg-surface px-2.5 text-[11px] font-semibold text-abyssal hover:bg-surface-muted"
                        >
                          {t(lang, 'receipt')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const isMembership = tx.category === 'Membership'
                            const itemName = tx.items?.[0]?.name || ''
                            const isRenew = itemName.toLowerCase().includes('perpanjang')
                            setDeleteTarget({
                              targetType: 'transaction',
                              targetId: tx.id,
                              summary: `${tx.receiptNo} · ${tx.customerName} (${tx.category})`,
                              amount: tx.totalAmount,
                              recordedByName: tx.recordedByName,
                              occurredAt: tx.createdAt,
                              isMembershipTx: isMembership,
                              isNewMemberTx: isMembership && !isRenew,
                            })
                          }}
                          className={`min-h-[30px] rounded border px-2.5 text-[11px] font-semibold ${
                            canDirectDeleteHistory(profile, tx.createdAt)
                              ? 'border-red-200 bg-surface text-signal-danger hover:bg-red-50'
                              : 'border-amber-300 bg-[#FEF3C7] text-[#92400E] hover:bg-amber-200'
                          }`}
                        >
                          {canDirectDeleteHistory(profile, tx.createdAt) ? t(lang, 'deleteBtn') : 'Ajukan Hapus'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filteredTransactions.length > 60 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle bg-canvas/60 px-4 py-3 text-xs">
                <span className="text-ink-muted">
                  Menampilkan {showAllTransactions ? filteredTransactions.length : 60} dari{' '}
                  {filteredTransactions.length} transaksi
                </span>
                <button
                  type="button"
                  onClick={() => setShowAllTransactions((prev) => !prev)}
                  className="min-h-[34px] rounded border border-border-subtle bg-surface px-3 text-xs font-semibold text-abyssal hover:bg-surface-muted"
                >
                  {showAllTransactions
                    ? 'Ringkas (60 Terbaru)'
                    : `Lihat Semua (${filteredTransactions.length})`}
                </button>
              </div>
            ) : null}
          </div>
        )}
      </section>

      {activeTxProofModal ? (
        <TransactionProofModal
          transaction={activeTxProofModal}
          lang={lang}
          onClose={() => setActiveTxProofModal(null)}
          onRefresh={onRefresh}
        />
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

      <TransactionHistoryPrintSheet
        open={Boolean(printTxJob)}
        title="Laporan Riwayat Transaksi Kasir"
        subtitle={txSearch.trim() ? `Pencarian: "${txSearch.trim()}"` : 'Semua kategori transaksi'}
        startDate={txStartDate && txEndDate && txStartDate > txEndDate ? txEndDate : txStartDate}
        endDate={txStartDate && txEndDate && txStartDate > txEndDate ? txStartDate : txEndDate}
        rows={printableTxRows}
        printedAt={printTxJob?.printedAt || ''}
        onAfterPrint={() => setPrintTxJob(null)}
      />
    </div>
  )
}
