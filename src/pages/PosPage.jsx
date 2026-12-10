import { useId, useMemo, useState } from 'react'
import { DeleteOrRequestModal } from '../components/DeleteOrRequestModal'
import { QrisProofUpload } from '../components/QrisProofUpload'
import { TransactionHistoryPrintSheet } from '../components/TransactionHistoryPrintSheet'
import { TransactionProofModal } from '../components/TransactionProofModal'
import { canDirectDeleteHistory } from '../repositories/authRepo'
import { cashierExpenseRepo } from '../repositories/cashierExpenseRepo'
import { posRepo } from '../repositories/posRepo'
import { resolveDayPricing } from '../repositories/settingsRepo'
import { formatDateTime, formatRupiah, getLocalDateKey } from '../utils/formatters'
import { t } from '../utils/i18n'
import { normalizeTransactionsForPrint } from '../utils/printHelpers'
import { useHistoryBack } from '../utils/useHistoryBack'
import { useTodayKey } from '../utils/useTodayKey'

const CATEGORY_FILTER_OPTIONS = [
  { id: 'all', label: 'Semua' },
  { id: 'Tiket Harian', label: 'Tiket Harian' },
  { id: 'Belanja', label: 'Belanja' },
  { id: 'Tiket & Belanja', label: 'Gabungan' },
  { id: 'Membership', label: 'Membership' },
]

export function PosPage({
  lang = 'id',
  profile,
  settings,
  catalog = [],
  inventoryItems = [],
  transactions = [],
  cashierExpenses = [],
  onRefresh,
  onPreviewReceipt,
  onOpenSavedReceipt,
}) {
  const formId = useId()
  const todayKey = useTodayKey()

  const [activeSubTab, setActiveSubTab] = useState('payment') // 'payment' | 'expense'
  const [selectedCatalogCategory, setSelectedCatalogCategory] = useState('all')
  const [ticketQty, setTicketQty] = useState({})
  const [cart, setCart] = useState([])
  const [customerName, setCustomerName] = useState('')
  const [note, setNote] = useState('')
  const [discountInput, setDiscountInput] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('Tunai')
  const [qrisProofWebp, setQrisProofWebp] = useState(null)

  const [activeTxProofModal, setActiveTxProofModal] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [expenseForm, setExpenseForm] = useState({
    title: '',
    amount: '',
    paymentMethod: 'Tunai',
    notes: '',
  })
  const [expenseSearch, setExpenseSearch] = useState('')
  const [savingExpense, setSavingExpense] = useState(false)
  const [deletingExpenseId, setDeletingExpenseId] = useState(null)

  const [txCategoryFilter, setTxCategoryFilter] = useState('all')
  const [showAllTransactions, setShowAllTransactions] = useState(false)
  const [txSearch, setTxSearch] = useState('')
  const [txStartDate, setTxStartDate] = useState('')
  const [txEndDate, setTxEndDate] = useState('')
  const [printTxJob, setPrintTxJob] = useState(null)

  const [statusMessage, setStatusMessage] = useState('')
  const [error, setError] = useState('')

  useHistoryBack(Boolean(deleteTarget), () => setDeleteTarget(null), 'pos-delete')

  // Daily visitor ticket pricing for today
  const unitWalkinPrice = settings?.walkinPrice ?? 30000
  const pricing = useMemo(
    () => resolveDayPricing(settings?.pricingConfig, todayKey),
    [settings?.pricingConfig, todayKey]
  )
  const ticketCategories = pricing.categories

  const getTicketQty = (catId) => Math.max(0, Math.round(Number(ticketQty[catId]) || 0))
  const setTicketQtyDirect = (catId, raw) => {
    setError('')
    const digits = String(raw || '').replace(/[^\d]/g, '')
    const next = digits === '' ? 0 : Math.max(0, parseInt(digits, 10) || 0)
    setTicketQty((prev) => ({ ...prev, [catId]: next }))
  }
  const updateTicketQty = (catId, delta) => {
    setError('')
    setTicketQty((prev) => {
      const cur = Math.max(0, Math.round(Number(prev[catId]) || 0))
      const next = Math.max(0, cur + delta)
      return { ...prev, [catId]: next }
    })
  }

  const selectedTickets = useMemo(() => {
    return ticketCategories
      .map((cat) => ({
        categoryId: cat.id,
        name: cat.name,
        qty: Math.max(0, Math.round(Number(ticketQty[cat.id]) || 0)),
        price: pricing.prices[cat.id] ?? unitWalkinPrice,
      }))
      .filter((line) => line.qty > 0)
  }, [ticketCategories, ticketQty, pricing.prices, unitWalkinPrice])

  // Product catalog & stock lookup
  const catalogCategories = useMemo(() => {
    const unique = Array.from(new Set(catalog.map((i) => i.category).filter(Boolean)))
    return ['all', ...unique]
  }, [catalog])

  const visibleCatalog = useMemo(() => {
    if (selectedCatalogCategory === 'all') return catalog
    return catalog.filter((item) => item.category === selectedCatalogCategory)
  }, [catalog, selectedCatalogCategory])

  const stockByPosItem = useMemo(() => {
    const map = new Map()
    inventoryItems.forEach((item) => {
      if (item.posItemId && item.isActive) map.set(item.posItemId, item)
    })
    return map
  }, [inventoryItems])
  const stockFor = (id) => stockByPosItem.get(id)?.stock

  const resolvedProductCart = useMemo(() => {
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

  const addProductToCart = (item) => {
    const stock = stockFor(item.id)
    const currentQty = cart.find((c) => c.id === item.id)?.qty || 0
    if (stock !== undefined && currentQty + 1 > stock) {
      setError(stock <= 0 ? `Stok ${item.name} habis.` : `Stok ${item.name} hanya ${stock}.`)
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

  const updateProductQty = (id, delta) => {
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

  const clearCart = () => {
    setTicketQty({})
    setCart([])
    setDiscountInput('')
    setError('')
  }

  // Totals
  const ticketTotal = useMemo(
    () => selectedTickets.reduce((sum, line) => sum + line.price * line.qty, 0),
    [selectedTickets]
  )
  const productTotal = useMemo(
    () => resolvedProductCart.reduce((sum, item) => sum + item.price * item.qty, 0),
    [resolvedProductCart]
  )
  const grossTotal = ticketTotal + productTotal
  const discountAmount = Math.min(
    grossTotal,
    Math.max(0, Math.round(Number(discountInput) || 0))
  )
  const finalTotal = Math.max(0, grossTotal - discountAmount)
  const hasAnyItem = selectedTickets.length > 0 || resolvedProductCart.length > 0

  const handleCheckout = (e) => {
    e.preventDefault()
    setError('')
    setStatusMessage('')
    if (!hasAnyItem) {
      setError('Pilih minimal satu tiket pengunjung harian atau produk belanja.')
      return
    }

    const hasTickets = selectedTickets.length > 0
    const hasProducts = resolvedProductCart.length > 0
    const categoryLabel =
      hasTickets && hasProducts
        ? 'Tiket & Belanja'
        : hasTickets
          ? 'Tiket Harian'
          : 'Belanja'

    const labelName =
      customerName.trim() || (hasTickets ? 'Pengunjung Harian' : 'Pelanggan Kasir')
    const cleanNote = note.trim()

    const receiptItems = [
      ...selectedTickets.map((line) => ({
        name: line.name,
        qty: line.qty,
        price: line.price,
        itemType: 'ticket',
      })),
      ...resolvedProductCart.map((item) => ({
        name: item.name,
        qty: item.qty,
        price: item.price,
        itemType: 'product',
      })),
    ]

    onPreviewReceipt({
      draftTransaction: {
        receiptNo: '',
        category: categoryLabel,
        customerName: labelName,
        note: cleanNote,
        paymentMethod,
        discountAmount,
        totalAmount: finalTotal,
        items: receiptItems,
      },
      onConfirm: async (requestId) => {
        const res = await posRepo.createPayment({
          requestId,
          customerName: labelName,
          note: cleanNote,
          paymentMethod,
          qrisProofWebp: ['QRIS', 'Transfer'].includes(paymentMethod) ? qrisProofWebp : null,
          ticketBreakdown: selectedTickets.map((line) => ({
            categoryId: line.categoryId,
            qty: line.qty,
          })),
          productItems: resolvedProductCart.map((item) => ({
            id: item.id,
            qty: item.qty,
          })),
          discountAmount,
        })
        setTicketQty({})
        setCart([])
        setCustomerName('')
        setNote('')
        setDiscountInput('')
        setPaymentMethod('Tunai')
        setQrisProofWebp(null)
        await onRefresh()
        return { transaction: res.transaction }
      },
    })
  }

  // Cashier expenses
  const todayExpenses = useMemo(
    () => cashierExpenses.filter((e) => getLocalDateKey(e.createdAt) === todayKey),
    [cashierExpenses, todayKey]
  )

  const filteredExpenses = useMemo(() => {
    const q = expenseSearch.trim().toLowerCase()
    if (!q) return cashierExpenses
    return cashierExpenses.filter(
      (e) =>
        (e.title || '').toLowerCase().includes(q) ||
        (e.notes || '').toLowerCase().includes(q) ||
        (e.recordedByName || '').toLowerCase().includes(q) ||
        (e.paymentMethod || '').toLowerCase().includes(q)
    )
  }, [cashierExpenses, expenseSearch])

  const handleSaveExpense = async (e) => {
    e.preventDefault()
    if (!expenseForm.title.trim() || Number(expenseForm.amount) <= 0) return
    setSavingExpense(true)
    setError('')
    setStatusMessage('')
    try {
      await cashierExpenseRepo.create(expenseForm)
      setExpenseForm({ title: '', amount: '', paymentMethod: 'Tunai', notes: '' })
      setStatusMessage('Pengeluaran kasir tersimpan.')
      await onRefresh()
    } catch (err) {
      setError(err.message || 'Gagal mencatat pengeluaran kasir.')
    } finally {
      setSavingExpense(false)
    }
  }

  const handleDeleteExpense = async (exp) => {
    setDeletingExpenseId(exp.id)
    setError('')
    setStatusMessage('')
    try {
      await cashierExpenseRepo.remove(exp.id)
      setStatusMessage(`Pengeluaran "${exp.title}" dihapus.`)
      await onRefresh()
    } catch (err) {
      setError(err.message || 'Gagal menghapus pengeluaran.')
    } finally {
      setDeletingExpenseId(null)
    }
  }

  // Unified transaction history
  const filteredTransactions = useMemo(() => {
    const q = txSearch.trim().toLowerCase()
    const [rangeStart, rangeEnd] =
      txStartDate && txEndDate && txStartDate > txEndDate
        ? [txEndDate, txStartDate]
        : [txStartDate, txEndDate]
    return transactions.filter((tx) => {
      if (txCategoryFilter !== 'all' && tx.category !== txCategoryFilter) return false
      const dateKey = getLocalDateKey(tx.createdAt)
      if (rangeStart && dateKey < rangeStart) return false
      if (rangeEnd && dateKey > rangeEnd) return false
      if (!q) return true
      return (
        (tx.customerName || '').toLowerCase().includes(q) ||
        (tx.note || '').toLowerCase().includes(q) ||
        (tx.receiptNo || '').toLowerCase().includes(q) ||
        (tx.recordedByName || '').toLowerCase().includes(q) ||
        (tx.category || '').toLowerCase().includes(q)
      )
    })
  }, [transactions, txCategoryFilter, txSearch, txStartDate, txEndDate])

  const printableTxRows = useMemo(
    () => normalizeTransactionsForPrint(filteredTransactions),
    [filteredTransactions]
  )

  const displayedTransactions = showAllTransactions
    ? filteredTransactions
    : filteredTransactions.slice(0, 20)

  return (
    <div className="space-y-6">
      {error ? (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-signal-danger">
          {error}
        </div>
      ) : null}

      {statusMessage ? (
        <div
          role="status"
          className="rounded-md border border-emerald-200 bg-[#F0FDF4] px-4 py-2.5 text-xs font-semibold text-signal-success"
        >
          {statusMessage}
        </div>
      ) : null}

      {/* Sub-tabs: Pembayaran | Pengeluaran Kasir */}
      <nav className="flex flex-wrap items-center gap-2 rounded-lg border border-border-subtle bg-surface p-2">
        <button
          type="button"
          onClick={() => setActiveSubTab('payment')}
          className={`min-h-[40px] rounded-md px-4 text-xs sm:text-sm font-semibold ${
            activeSubTab === 'payment'
              ? 'bg-brand-primary text-white'
              : 'bg-canvas text-ink-muted hover:bg-surface-muted hover:text-abyssal'
          }`}
        >
          Pembayaran
        </button>
        <button
          type="button"
          onClick={() => setActiveSubTab('expense')}
          className={`min-h-[40px] rounded-md px-4 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 ${
            activeSubTab === 'expense'
              ? 'bg-brand-primary text-white'
              : 'bg-canvas text-ink-muted hover:bg-surface-muted hover:text-abyssal'
          }`}
        >
          <span>Pengeluaran Kasir</span>
          {todayExpenses.length > 0 ? (
            <span
              className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                activeSubTab === 'expense'
                  ? 'bg-white/20 text-white'
                  : 'bg-amber-100 text-amber-900'
              }`}
            >
              {todayExpenses.length}
            </span>
          ) : null}
        </button>
      </nav>

      {activeSubTab === 'payment' ? (
        <div className="space-y-6">
          {/* Top Split: Selection (Left) + Unified Cart/Checkout (Right) */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Daily Visitor Tickets + Product Catalog */}
        <div className="xl:col-span-7 space-y-5">
          {/* Card 1: Tiket Pengunjung Harian */}
          <section className="rounded-lg border border-border-subtle bg-surface p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3">
              <div>
                <h2 className="text-base font-bold text-abyssal">Tiket Pengunjung Harian</h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Pilih tiket masuk harian. Bisa digabung langsung dengan produk di bawah dalam 1 struk.
                </p>
              </div>
              <span className="rounded-md border border-brand-border bg-brand-tint px-2.5 py-1 font-mono text-xs font-semibold text-brand-primary-hover tabular-nums">
                {pricing.label || `${formatRupiah(unitWalkinPrice)} / orang`}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {ticketCategories.map((cat) => {
                const count = getTicketQty(cat.id)
                const price = pricing.prices[cat.id] ?? unitWalkinPrice
                return (
                  <div
                    key={cat.id}
                    className={`flex items-center justify-between gap-3 rounded-md border px-3.5 py-3 transition-colors ${
                      count > 0
                        ? 'border-brand-primary bg-brand-tint/40'
                        : 'border-border-subtle bg-canvas'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-abyssal truncate">{cat.name}</p>
                      <p className="font-mono text-xs font-semibold text-brand-primary-hover tabular-nums mt-0.5">
                        {formatRupiah(price)}
                      </p>
                    </div>
                    <div className="flex items-stretch overflow-hidden rounded-md border border-border-subtle bg-surface shrink-0">
                      <button
                        type="button"
                        aria-label={`Kurangi ${cat.name}`}
                        onClick={() => updateTicketQty(cat.id, -1)}
                        disabled={count <= 0}
                        className="flex w-9 h-9 items-center justify-center text-lg font-bold text-abyssal hover:bg-brand-tint disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        −
                      </button>
                      <input
                        type="text"
                        inputMode="numeric"
                        aria-label={`Jumlah ${cat.name}`}
                        value={String(count)}
                        onChange={(e) => setTicketQtyDirect(cat.id, e.target.value)}
                        onFocus={(e) => e.target.select()}
                        className="w-12 h-9 border-x border-border-subtle bg-transparent text-center font-mono text-sm font-bold text-abyssal tabular-nums outline-none"
                      />
                      <button
                        type="button"
                        aria-label={`Tambah ${cat.name}`}
                        onClick={() => updateTicketQty(cat.id, 1)}
                        className="flex w-9 h-9 items-center justify-center text-lg font-bold text-abyssal hover:bg-brand-tint"
                      >
                        +
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>

          {/* Card 2: Produk & Menu Belanja */}
          <section className="rounded-lg border border-border-subtle bg-surface p-5 space-y-4">
            <div className="border-b border-border-subtle pb-3">
              <h2 className="text-base font-bold text-abyssal">Produk &amp; Menu Belanja</h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Klik produk untuk menambahkan ke struk. Pengaturan &amp; edit produk ada di tab Stok.
              </p>
            </div>

            {catalogCategories.length > 2 ? (
              <div className="flex flex-wrap gap-1.5">
                {catalogCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCatalogCategory(cat)}
                    className={`min-h-[32px] rounded px-3 text-xs font-semibold ${
                      selectedCatalogCategory === cat
                        ? 'bg-abyssal text-white'
                        : 'bg-canvas text-ink-muted hover:text-abyssal'
                    }`}
                  >
                    {cat === 'all' ? 'Semua' : cat}
                  </button>
                ))}
              </div>
            ) : null}

            {visibleCatalog.length === 0 ? (
              <div className="rounded-md border border-dashed border-border-subtle bg-canvas px-4 py-6 text-center text-xs text-ink-muted">
                Belum ada produk yang dijual. Tambahkan atau aktifkan status &ldquo;Dijual&rdquo; di tab Stok.
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {visibleCatalog.map((item) => {
                  const inCart = cart.find((c) => c.id === item.id)?.qty || 0
                  const stock = stockFor(item.id)
                  const outOfStock = stock !== undefined && stock <= 0
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={outOfStock}
                      onClick={() => addProductToCart(item)}
                      className={`relative rounded-md border p-3.5 text-left transition-colors ${
                        outOfStock
                          ? 'border-border-subtle bg-canvas opacity-55 cursor-not-allowed'
                          : inCart > 0
                            ? 'border-brand-primary bg-brand-tint/40'
                            : 'border-border-subtle bg-surface hover:border-brand-border hover:bg-canvas'
                      }`}
                    >
                      {inCart > 0 ? (
                        <span className="absolute top-2 right-2 rounded-full bg-brand-primary px-2 py-0.5 font-mono text-[10px] font-bold text-white tabular-nums">
                          x{inCart}
                        </span>
                      ) : null}
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted truncate pr-7">
                        {item.category}
                      </p>
                      <p className="mt-0.5 text-sm font-bold text-abyssal line-clamp-2">
                        {item.name}
                      </p>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-extrabold text-brand-primary-hover tabular-nums">
                          {formatRupiah(item.price)}
                        </span>
                        {stock !== undefined ? (
                          <span
                            className={`font-mono text-[10px] font-semibold tabular-nums ${
                              stock <= 0 ? 'text-signal-danger' : 'text-ink-muted'
                            }`}
                          >
                            {stock <= 0 ? 'Habis' : `Stok ${stock}`}
                          </span>
                        ) : null}
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right: Unified Cart & Checkout + Today's Cashier Expenses */}
        <div className="xl:col-span-5 space-y-5">
          <section className="rounded-lg border border-border-subtle bg-surface p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <div>
                <h2 className="text-base font-bold text-abyssal">Keranjang Pembayaran</h2>
                <p className="text-[11px] text-ink-muted mt-0.5">
                  Semua tiket &amp; produk dicetak dalam 1 struk
                </p>
              </div>
              {hasAnyItem ? (
                <button
                  type="button"
                  onClick={clearCart}
                  className="text-xs font-semibold text-signal-danger hover:underline"
                >
                  Kosongkan
                </button>
              ) : null}
            </div>

            {!hasAnyItem ? (
              <div className="rounded-md border border-dashed border-border-subtle bg-canvas px-4 py-6 text-center text-xs text-ink-muted">
                Belum ada item dipilih. Pilih tiket pengunjung harian atau produk belanja di sebelah kiri.
              </div>
            ) : (
              <ul className="divide-y divide-border-subtle rounded-md border border-border-subtle bg-canvas/50">
                {selectedTickets.map((line) => (
                  <li
                    key={`t-${line.categoryId}`}
                    className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-brand-tint border border-brand-border px-1.5 py-0.5 text-[10px] font-bold text-brand-primary-hover">
                          Tiket
                        </span>
                        <span className="font-semibold text-abyssal truncate">{line.name}</span>
                      </div>
                      <p className="font-mono text-[11px] text-ink-muted tabular-nums mt-0.5">
                        {formatRupiah(line.price)} × {line.qty}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="flex items-center rounded border border-border-subtle bg-surface">
                        <button
                          type="button"
                          onClick={() => updateTicketQty(line.categoryId, -1)}
                          className="w-7 h-7 text-sm font-bold text-abyssal hover:bg-canvas"
                        >
                          −
                        </button>
                        <span className="w-7 text-center font-mono text-xs font-bold tabular-nums">
                          {line.qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateTicketQty(line.categoryId, 1)}
                          className="w-7 h-7 text-sm font-bold text-abyssal hover:bg-canvas"
                        >
                          +
                        </button>
                      </div>
                      <span className="w-20 text-right font-mono font-bold text-abyssal tabular-nums">
                        {formatRupiah(line.price * line.qty)}
                      </span>
                    </div>
                  </li>
                ))}

                {resolvedProductCart.map((item) => (
                  <li
                    key={`p-${item.id}`}
                    className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-slate-100 border border-slate-300 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                          Produk
                        </span>
                        <span className="font-semibold text-abyssal truncate">{item.name}</span>
                      </div>
                      <p className="font-mono text-[11px] text-ink-muted tabular-nums mt-0.5">
                        {formatRupiah(item.price)} × {item.qty}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="flex items-center rounded border border-border-subtle bg-surface">
                        <button
                          type="button"
                          onClick={() => updateProductQty(item.id, -1)}
                          className="w-7 h-7 text-sm font-bold text-abyssal hover:bg-canvas"
                        >
                          −
                        </button>
                        <span className="w-7 text-center font-mono text-xs font-bold tabular-nums">
                          {item.qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateProductQty(item.id, 1)}
                          className="w-7 h-7 text-sm font-bold text-abyssal hover:bg-canvas"
                        >
                          +
                        </button>
                      </div>
                      <span className="w-20 text-right font-mono font-bold text-abyssal tabular-nums">
                        {formatRupiah(item.price * item.qty)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <form onSubmit={handleCheckout} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor={`${formId}-customer`}
                    className="block text-xs font-semibold text-abyssal mb-1"
                  >
                    Nama Pelanggan (opsional)
                  </label>
                  <input
                    id={`${formId}-customer`}
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder={selectedTickets.length > 0 ? 'Pengunjung Harian' : 'Pelanggan Kasir'}
                    className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
                  />
                </div>
                <div>
                  <label
                    htmlFor={`${formId}-pay`}
                    className="block text-xs font-semibold text-abyssal mb-1"
                  >
                    {t(lang, 'paymentMethod')}
                  </label>
                  <select
                    id={`${formId}-pay`}
                    value={paymentMethod}
                    onChange={(e) => {
                      setPaymentMethod(e.target.value)
                      if (!['QRIS', 'Transfer'].includes(e.target.value)) setQrisProofWebp(null)
                    }}
                    className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 text-sm font-medium text-abyssal"
                  >
                    <option value="Tunai">{t(lang, 'cash')}</option>
                    <option value="QRIS">QRIS</option>
                    <option value="Transfer">Transfer</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor={`${formId}-note`}
                    className="block text-xs font-semibold text-abyssal mb-1"
                  >
                    Keterangan (opsional)
                  </label>
                  <input
                    id={`${formId}-note`}
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Contoh: Tamu warga, promo..."
                    className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
                  />
                </div>
                <div>
                  <label
                    htmlFor={`${formId}-discount`}
                    className="block text-xs font-semibold text-abyssal mb-1"
                  >
                    Diskon Total (Rp)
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
              </div>

              {['QRIS', 'Transfer'].includes(paymentMethod) ? (
                <QrisProofUpload
                  label={t(lang, 'uploadQrisPhoto')}
                  value={qrisProofWebp}
                  onChange={setQrisProofWebp}
                  lang={lang}
                  idPrefix="payment-qris"
                />
              ) : null}

              <div className="rounded-md border border-border-subtle bg-canvas px-4 py-3 space-y-1">
                {discountAmount > 0 ? (
                  <>
                    <div className="flex items-center justify-between text-xs text-ink-muted">
                      <span>Subtotal</span>
                      <span className="font-mono tabular-nums">{formatRupiah(grossTotal)}</span>
                    </div>
                    <div className="flex items-center justify-between text-xs text-emerald-700">
                      <span>Diskon Total</span>
                      <span className="font-mono font-semibold tabular-nums">
                        -{formatRupiah(discountAmount)}
                      </span>
                    </div>
                  </>
                ) : null}
                <div className="flex items-center justify-between pt-0.5">
                  <span className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                    Total Bayar
                  </span>
                  <span className="font-mono text-lg font-extrabold text-abyssal tabular-nums">
                    {formatRupiah(finalTotal)}
                  </span>
                </div>
              </div>

              <button
                type="submit"
                disabled={!hasAnyItem}
                className="w-full min-h-[44px] rounded-md bg-brand-primary px-4 text-sm font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-50 transition-colors"
              >
                Pratinjau &amp; Simpan Struk
              </button>
            </form>
          </section>
        </div>
      </div>

      {/* Bottom: Single Unified Payment History Table */}
      <section className="rounded-lg border border-border-subtle bg-surface overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-abyssal">Riwayat Pembayaran</h2>
            <p className="text-xs text-ink-muted mt-0.5">
              {filteredTransactions.length} transaksi tercatat
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {CATEGORY_FILTER_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTxCategoryFilter(opt.id)}
                className={`min-h-[32px] rounded px-2.5 text-xs font-semibold ${
                  txCategoryFilter === opt.id
                    ? 'bg-abyssal text-white'
                    : 'bg-canvas text-ink-muted hover:text-abyssal'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-canvas px-5 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              aria-label="Cari riwayat pembayaran"
              value={txSearch}
              onChange={(e) => setTxSearch(e.target.value)}
              placeholder="Cari nama, no. struk, keterangan, atau staf..."
              className="w-full sm:w-64 min-h-[36px] rounded-md border border-border-subtle bg-white px-3 text-xs text-abyssal"
            />
            <input
              type="date"
              aria-label="Dari tanggal"
              value={txStartDate}
              onChange={(e) => setTxStartDate(e.target.value)}
              className="min-h-[36px] rounded-md border border-border-subtle bg-white px-2.5 font-mono text-xs text-abyssal"
            />
            <span className="text-xs text-ink-muted">s/d</span>
            <input
              type="date"
              aria-label="Sampai tanggal"
              value={txEndDate}
              onChange={(e) => setTxEndDate(e.target.value)}
              className="min-h-[36px] rounded-md border border-border-subtle bg-white px-2.5 font-mono text-xs text-abyssal"
            />
            {txSearch || txStartDate || txEndDate || txCategoryFilter !== 'all' ? (
              <button
                type="button"
                onClick={() => {
                  setTxSearch('')
                  setTxStartDate('')
                  setTxEndDate('')
                  setTxCategoryFilter('all')
                }}
                className="min-h-[36px] rounded-md border border-border-subtle bg-white px-3 text-xs font-semibold text-ink-muted hover:text-abyssal"
              >
                Reset
              </button>
            ) : null}
          </div>

          <button
            type="button"
            disabled={filteredTransactions.length === 0}
            onClick={() =>
              setPrintTxJob({
                printedAt: new Date().toISOString(),
              })
            }
            className="min-h-[36px] rounded-md border border-brand-border bg-brand-tint px-3 text-xs font-semibold text-brand-primary-hover hover:bg-brand-tint/80 disabled:opacity-40"
          >
            Cetak PDF
          </button>
        </div>

        {filteredTransactions.length === 0 ? (
          <p className="p-8 text-center text-sm text-ink-muted">
            Belum ada riwayat pembayaran pada filter ini.
          </p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border-subtle bg-canvas text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    <th className="py-3 px-4">Waktu</th>
                    <th className="py-3 px-4">No. Struk</th>
                    <th className="py-3 px-4">Pelanggan &amp; Rincian</th>
                    <th className="py-3 px-4">Keterangan</th>
                    <th className="py-3 px-4">Kategori</th>
                    <th className="py-3 px-4">Bayar</th>
                    <th className="py-3 px-4 text-right">Total</th>
                    <th className="py-3 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle text-xs">
                  {displayedTransactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-canvas/60 align-top">
                      <td className="py-3 px-4 font-mono text-ink-muted tabular-nums whitespace-nowrap">
                        {formatDateTime(tx.createdAt)}
                        <div className="font-sans text-[10px] text-ink-muted mt-0.5">
                          {tx.recordedByName || 'Staf Costa Gym'}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono font-semibold text-abyssal whitespace-nowrap">
                        {tx.receiptNo}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-abyssal">{tx.customerName}</p>
                        {tx.items?.length ? (
                          <p className="text-[11px] text-ink-muted mt-0.5">
                            {tx.items.map((item) => `${item.name} x${item.qty}`).join(' · ')}
                          </p>
                        ) : null}
                      </td>
                      <td className="py-3 px-4 max-w-[180px]">
                        {tx.note ? (
                          <span className="text-abyssal break-words">{tx.note}</span>
                        ) : (
                          <span className="text-ink-muted/60">-</span>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-block rounded px-2 py-0.5 text-[11px] font-semibold border ${
                            tx.category === 'Tiket & Belanja'
                              ? 'border-brand-border bg-brand-tint text-brand-primary-hover'
                              : tx.category === 'Tiket Harian'
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                : tx.category === 'Membership'
                                  ? 'border-sky-200 bg-sky-50 text-sky-800'
                                  : 'border-border-subtle bg-canvas text-abyssal'
                          }`}
                        >
                          {tx.category}
                        </span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="rounded bg-canvas px-2 py-0.5 font-semibold text-abyssal border border-border-subtle">
                          {tx.paymentMethod}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-abyssal tabular-nums whitespace-nowrap">
                        <div>{formatRupiah(tx.totalAmount)}</div>
                        {Number(tx.discountAmount || 0) > 0 ? (
                          <span className="mt-0.5 inline-block rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                            Diskon -{formatRupiah(tx.discountAmount)}
                          </span>
                        ) : null}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenSavedReceipt?.(tx)}
                            className="min-h-[30px] rounded border border-border-subtle bg-surface px-2.5 text-[11px] font-semibold text-abyssal hover:bg-canvas"
                          >
                            Struk
                          </button>
                          {['QRIS', 'Transfer'].includes(tx.paymentMethod) ? (
                            <button
                              type="button"
                              onClick={() => setActiveTxProofModal(tx)}
                              className={`min-h-[30px] rounded px-2.5 text-[11px] font-semibold ${
                                tx.qrisProofUrl
                                  ? 'border border-brand-border bg-brand-tint text-brand-primary-hover'
                                  : 'border border-border-subtle bg-surface text-abyssal hover:bg-canvas'
                              }`}
                            >
                              {tx.qrisProofUrl ? 'Bukti' : 'Upload'}
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                targetType: 'transaction',
                                targetId: tx.id,
                                summary: `${tx.receiptNo} · ${tx.customerName} (${tx.category})`,
                                amount: tx.totalAmount,
                                recordedByName: tx.recordedByName,
                                occurredAt: tx.createdAt,
                              })
                            }
                            className={`min-h-[30px] rounded border px-2.5 text-[11px] font-semibold ${
                              canDirectDeleteHistory(profile, tx.createdAt)
                                ? 'border-red-200 bg-surface text-signal-danger hover:bg-red-50'
                                : 'border-amber-300 bg-[#FEF3C7] text-[#92400E] hover:bg-amber-200'
                            }`}
                          >
                            {canDirectDeleteHistory(profile, tx.createdAt)
                              ? t(lang, 'deleteBtn')
                              : 'Ajukan Hapus'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {filteredTransactions.length > 20 ? (
              <div className="border-t border-border-subtle px-5 py-3 text-center">
                <button
                  type="button"
                  onClick={() => setShowAllTransactions((v) => !v)}
                  className="text-xs font-semibold text-brand-primary-hover hover:underline"
                >
                  {showAllTransactions
                    ? 'Tampilkan 20 terbaru'
                    : `Tampilkan semua (${filteredTransactions.length} transaksi)`}
                </button>
              </div>
            ) : null}
          </>
        )}
      </section>
        </div>
      ) : (
        /* Sub-tab 2: Pengeluaran Kasir */
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <section className="xl:col-span-4 rounded-lg border border-border-subtle bg-surface p-5 space-y-4">
            <div className="border-b border-border-subtle pb-3">
              <h2 className="text-base font-bold text-abyssal">Catat Pengeluaran Kasir</h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Pengeluaran harian dari laci kasir (galon, es batu, plastik, dll). Otomatis mengurangi kas shift &amp; masuk pembukuan.
              </p>
            </div>
            <form onSubmit={handleSaveExpense} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-abyssal mb-1">
                  Keperluan / Keterangan
                </label>
                <input
                  type="text"
                  required
                  value={expenseForm.title}
                  onChange={(e) => setExpenseForm((f) => ({ ...f, title: e.target.value }))}
                  placeholder="Contoh: Beli galon air, plastik, es batu"
                  className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-abyssal mb-1">
                    Nominal (Rp)
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={expenseForm.amount}
                    onChange={(e) =>
                      setExpenseForm((f) => ({
                        ...f,
                        amount: e.target.value.replace(/[^\d]/g, ''),
                      }))
                    }
                    className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 font-mono text-sm text-abyssal"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-abyssal mb-1">Metode</label>
                  <select
                    value={expenseForm.paymentMethod}
                    onChange={(e) =>
                      setExpenseForm((f) => ({ ...f, paymentMethod: e.target.value }))
                    }
                    className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
                  >
                    <option value="Tunai">Tunai</option>
                    <option value="QRIS">QRIS</option>
                    <option value="Transfer">Transfer</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-abyssal mb-1">
                  Catatan (opsional)
                </label>
                <input
                  type="text"
                  value={expenseForm.notes}
                  onChange={(e) => setExpenseForm((f) => ({ ...f, notes: e.target.value }))}
                  placeholder="Detail tambahan..."
                  className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
                />
              </div>
              <button
                type="submit"
                disabled={savingExpense}
                className="w-full min-h-[44px] rounded-md bg-brand-primary px-4 text-sm font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
              >
                {savingExpense ? 'Menyimpan...' : 'Simpan Pengeluaran'}
              </button>
            </form>
          </section>

          <section className="xl:col-span-8 rounded-lg border border-border-subtle bg-surface overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-abyssal">Riwayat Pengeluaran Kasir</h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Hari ini:{' '}
                  <span className="font-mono font-bold text-signal-danger tabular-nums">
                    -{formatRupiah(todayExpenses.reduce((s, e) => s + Number(e.amount || 0), 0))}
                  </span>{' '}
                  ({todayExpenses.length} catatan)
                </p>
              </div>
              <input
                type="search"
                aria-label="Cari pengeluaran kasir"
                value={expenseSearch}
                onChange={(e) => setExpenseSearch(e.target.value)}
                placeholder="Cari keperluan, catatan, atau staf..."
                className="w-full sm:w-64 min-h-[36px] rounded-md border border-border-subtle bg-canvas px-3 text-xs text-abyssal"
              />
            </div>

            {filteredExpenses.length === 0 ? (
              <p className="p-8 text-center text-sm text-ink-muted">
                Belum ada catatan pengeluaran kasir.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-border-subtle bg-canvas text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                      <th className="py-3 px-4">Waktu</th>
                      <th className="py-3 px-4">Keperluan</th>
                      <th className="py-3 px-4">Metode</th>
                      <th className="py-3 px-4">Staf</th>
                      <th className="py-3 px-4 text-right">Nominal</th>
                      <th className="py-3 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle text-xs">
                    {filteredExpenses.map((exp) => (
                      <tr key={exp.id} className="hover:bg-canvas/60">
                        <td className="py-3 px-4 font-mono text-ink-muted tabular-nums whitespace-nowrap">
                          {formatDateTime(exp.createdAt)}
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-semibold text-abyssal">{exp.title}</p>
                          {exp.notes ? (
                            <p className="text-[11px] text-ink-muted mt-0.5">{exp.notes}</p>
                          ) : null}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span className="rounded bg-canvas px-2 py-0.5 font-semibold text-abyssal border border-border-subtle">
                            {exp.paymentMethod}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-ink-muted whitespace-nowrap">
                          {exp.recordedByName || 'Staf Costa Gym'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-signal-danger tabular-nums whitespace-nowrap">
                          -{formatRupiah(exp.amount)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {canDirectDeleteHistory(profile, exp.createdAt) ? (
                            <button
                              type="button"
                              disabled={deletingExpenseId === exp.id}
                              onClick={() => handleDeleteExpense(exp)}
                              className="min-h-[30px] rounded border border-red-200 bg-surface px-2.5 text-[11px] font-semibold text-signal-danger hover:bg-red-50 disabled:opacity-50"
                            >
                              Hapus
                            </button>
                          ) : (
                            <span className="text-[11px] text-ink-muted">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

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
        title="Laporan Riwayat Pembayaran"
        subtitle={txCategoryFilter !== 'all' ? `Kategori: ${txCategoryFilter}` : ''}
        startDate={txStartDate}
        endDate={txEndDate}
        rows={printableTxRows}
        printedAt={printTxJob?.printedAt || ''}
        onAfterPrint={() => setPrintTxJob(null)}
      />
    </div>
  )
}
