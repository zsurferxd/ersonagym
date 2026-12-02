import { useEffect, useId, useMemo, useState } from 'react'
import { DeleteOrRequestModal } from '../components/DeleteOrRequestModal'
import { MediaImage } from '../components/MediaImage'
import { QrisProofUpload } from '../components/QrisProofUpload'
import { posRepo } from '../repositories/posRepo'
import { formatDateTime, formatRupiah, getLocalDateKey, isWithinOneHour } from '../utils/formatters'
import { t, translateCategory } from '../utils/i18n'
import { useHistoryBack } from '../utils/useHistoryBack'

export function PosPage({
  lang = 'id',
  profile,
  catalog = [],
  transactions = [],
  onRefresh,
  onPreviewReceipt,
  onOpenSavedReceipt,
}) {
  const formId = useId()
  const [selectedCategory, setSelectedCategory] = useState('all')
  const [showAddMenu, setShowAddMenu] = useState(false)
  const [menuForm, setMenuForm] = useState({ name: '', category: 'Minuman', price: '' })
  const [savingMenu, setSavingMenu] = useState(false)

  const [cart, setCart] = useState([])
  const [customerName, setCustomerName] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('Tunai')
  const [qrisProofWebp, setQrisProofWebp] = useState(null)

  const [activeTxProofModal, setActiveTxProofModal] = useState(null)
  const [pendingProofWebp, setPendingProofWebp] = useState(null)
  const [savingProof, setSavingProof] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [txSearch, setTxSearch] = useState('')
  const [txDate, setTxDate] = useState('')

  const filteredTransactions = useMemo(() => {
    const q = txSearch.trim().toLowerCase()
    return transactions.filter((tx) => {
      if (txDate && getLocalDateKey(tx.createdAt) !== txDate) return false
      if (!q) return true
      return (
        (tx.customerName || '').toLowerCase().includes(q) ||
        (tx.receiptNo || '').toLowerCase().includes(q) ||
        (tx.recordedByName || '').toLowerCase().includes(q) ||
        (tx.category || '').toLowerCase().includes(q)
      )
    })
  }, [transactions, txSearch, txDate])

  useHistoryBack(showAddMenu, () => setShowAddMenu(false), 'pos-add-menu')
  useHistoryBack(Boolean(activeTxProofModal), () => setActiveTxProofModal(null), 'pos-qris')
  useHistoryBack(Boolean(deleteTarget), () => setDeleteTarget(null), 'pos-delete')
  const [statusMessage, setStatusMessage] = useState('')
  const [error, setError] = useState('')

  const isOwner = profile?.role === 'owner'

  useEffect(() => {
    if (!activeTxProofModal) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape' && !savingProof) setActiveTxProofModal(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [activeTxProofModal, savingProof])

  const categories = useMemo(() => {
    const unique = Array.from(new Set(catalog.map((i) => i.category).filter(Boolean)))
    return ['all', ...unique]
  }, [catalog])

  const visibleCatalog = useMemo(() => {
    if (selectedCategory === 'all') return catalog
    return catalog.filter((item) => item.category === selectedCategory)
  }, [catalog, selectedCategory])

  const cartTotal = useMemo(
    () => cart.reduce((sum, item) => sum + item.price * item.qty, 0),
    [cart]
  )

  const addToCart = (item) => {
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.id === item.id)
      if (idx >= 0) {
        return prev.map((c, i) => (i === idx ? { ...c, qty: c.qty + 1 } : c))
      }
      return [...prev, { id: item.id, name: item.name, price: item.price, qty: 1 }]
    })
  }

  const updateCartQty = (id, delta) => {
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
    try {
      await posRepo.addCatalogItem({
        name: menuForm.name.trim(),
        category: menuForm.category.trim() || 'Minuman',
        price: Number(menuForm.price) || 0,
      })
      setMenuForm({ name: '', category: 'Minuman', price: '' })
      setShowAddMenu(false)
      await onRefresh()
    } catch (err) {
      setError(err.message || 'Gagal menyimpan item kasir.')
    } finally {
      setSavingMenu(false)
    }
  }

  const handleCheckout = (e) => {
    e.preventDefault()
    if (cart.length === 0) return
    setStatusMessage('')
    const itemsSnapshot = cart.map((c) => ({ name: c.name, qty: c.qty, price: c.price }))
    const customerSnapshot = customerName.trim() || 'Pelanggan Kasir'

    onPreviewReceipt({
      draftTransaction: {
        receiptNo: '',
        category: 'Belanja',
        customerName: customerSnapshot,
        paymentMethod,
        totalAmount: cartTotal,
        items: itemsSnapshot,
      },
      onConfirm: async () => {
        const tx = await posRepo.recordTransaction({
          category: 'Belanja',
          customerName: customerSnapshot,
          paymentMethod,
          qrisProofWebp: paymentMethod === 'QRIS' ? qrisProofWebp : null,
          items: itemsSnapshot,
        })
        setCart([])
        setCustomerName('')
        setPaymentMethod('Tunai')
        setQrisProofWebp(null)
        await onRefresh()
        return { transaction: tx }
      },
    })
  }

  const handleSaveProof = async (e) => {
    e.preventDefault()
    if (!activeTxProofModal || !pendingProofWebp) return
    setSavingProof(true)
    setError('')
    try {
      await posRepo.attachQrisProof(activeTxProofModal.id, pendingProofWebp)
      setActiveTxProofModal(null)
      setPendingProofWebp(null)
      await onRefresh()
    } catch (err) {
      setError(err.message || 'Gagal mengunggah bukti QRIS.')
    } finally {
      setSavingProof(false)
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
            <button
              type="button"
              onClick={() => setShowAddMenu((prev) => !prev)}
              className="min-h-[38px] rounded-md border border-border-subtle bg-canvas px-3 text-xs font-semibold text-abyssal hover:bg-surface-muted"
            >
              {showAddMenu ? t(lang, 'cancel') : `+ ${t(lang, 'addMenu')}`}
            </button>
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
              {visibleCatalog.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => addToCart(item)}
                  className="rounded-md border border-border-subtle bg-canvas p-3.5 text-left hover:border-brand-primary hover:bg-brand-tint transition-colors flex flex-col justify-between gap-2 min-h-[92px]"
                >
                  <div>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                      {item.category}
                    </span>
                    <p className="text-sm font-bold text-abyssal leading-snug mt-0.5">
                      {item.name}
                    </p>
                  </div>
                  <p className="font-mono text-xs font-bold text-brand-primary-hover tabular-nums">
                    {formatRupiah(item.price)}
                  </p>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Right Cart */}
        <section className="xl:col-span-5 rounded-lg border border-border-subtle bg-surface p-5 h-fit space-y-4">
          <div className="flex items-center justify-between border-b border-border-subtle pb-3">
            <h2 className="text-base font-bold text-abyssal">{t(lang, 'cart')}</h2>
            <span className="font-mono text-xs font-semibold text-ink-muted tabular-nums">
              {cart.reduce((s, c) => s + c.qty, 0)} item
            </span>
          </div>

          {cart.length === 0 ? (
            <p className="py-8 text-center text-xs text-ink-muted">{t(lang, 'emptyCart')}</p>
          ) : (
            <ul className="divide-y divide-border-subtle">
              {cart.map((item) => (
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
                  if (e.target.value !== 'QRIS') setQrisProofWebp(null)
                }}
                className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
              >
                <option value="Tunai">{t(lang, 'cash')}</option>
                <option value="QRIS">QRIS</option>
                <option value="Transfer">Transfer</option>
              </select>
            </div>

            {paymentMethod === 'QRIS' ? (
              <QrisProofUpload
                label={t(lang, 'uploadQrisPhoto')}
                value={qrisProofWebp}
                onChange={setQrisProofWebp}
                lang={lang}
                idPrefix="pos-qris"
              />
            ) : null}

            <div className="flex items-center justify-between rounded-md border border-border-subtle bg-canvas px-4 py-3">
              <span className="text-xs font-semibold text-ink-muted">{t(lang, 'total')}</span>
              <span className="font-mono text-lg font-extrabold text-abyssal tabular-nums">
                {formatRupiah(cartTotal)}
              </span>
            </div>

            <button
              type="submit"
              disabled={cart.length === 0}
              className="w-full min-h-[44px] rounded-md bg-brand-primary px-4 text-sm font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-50"
            >
              {t(lang, 'receipt')} &amp; {t(lang, 'save')}
            </button>
          </form>
        </section>
      </div>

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
              className="w-full sm:w-64 min-h-[38px] rounded-md border border-border-subtle bg-canvas px-3 text-xs text-abyssal"
            />
            <input
              type="date"
              aria-label="Filter tanggal transaksi"
              value={txDate}
              onChange={(e) => setTxDate(e.target.value)}
              className="min-h-[38px] rounded-md border border-border-subtle bg-canvas px-2.5 font-mono text-xs text-abyssal"
            />
            {txSearch || txDate ? (
              <button
                type="button"
                onClick={() => {
                  setTxSearch('')
                  setTxDate('')
                }}
                className="min-h-[38px] rounded-md border border-border-subtle bg-surface px-3 text-xs font-semibold text-ink-muted hover:text-abyssal"
              >
                Reset
              </button>
            ) : null}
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
                {filteredTransactions.slice(0, 60).map((tx) => (
                  <tr key={tx.id} className="hover:bg-canvas/60">
                    <td className="py-3 px-4 font-mono font-semibold text-abyssal whitespace-nowrap">
                      {tx.receiptNo}
                    </td>
                    <td className="py-3 px-4 font-mono text-ink-muted tabular-nums whitespace-nowrap">
                      {formatDateTime(tx.createdAt)}
                    </td>
                    <td className="py-3 px-4 font-semibold text-abyssal">{tx.customerName}</td>
                    <td className="py-3 px-4">{translateCategory(lang, tx.category)}</td>
                    <td className="py-3 px-4">
                      <span className="rounded border border-border-subtle bg-canvas px-2 py-0.5 font-semibold text-abyssal">
                        {tx.paymentMethod}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-ink-muted">
                      {tx.recordedByName || 'Staf Costa Gym'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-abyssal tabular-nums whitespace-nowrap">
                      {formatRupiah(tx.totalAmount)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {tx.paymentMethod === 'QRIS' ? (
                          <button
                            type="button"
                            onClick={() => {
                              setPendingProofWebp(null)
                              setActiveTxProofModal(tx)
                            }}
                            className={`min-h-[30px] rounded px-2.5 text-[11px] font-semibold ${
                              tx.qrisProofUrl
                                ? 'border border-brand-border bg-brand-tint text-brand-primary-hover'
                                : 'border border-border-subtle bg-surface text-abyssal hover:bg-surface-muted'
                            }`}
                          >
                            {tx.qrisProofUrl ? 'QRIS' : t(lang, 'uploadProof')}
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
                            isOwner || isWithinOneHour(tx.createdAt)
                              ? 'border-red-200 bg-surface text-signal-danger hover:bg-red-50'
                              : 'border-amber-300 bg-[#FEF3C7] text-[#92400E] hover:bg-amber-200'
                          }`}
                        >
                          {isOwner || isWithinOneHour(tx.createdAt) ? t(lang, 'deleteBtn') : 'Ajukan Hapus'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {activeTxProofModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label={t(lang, 'close')}
            onClick={savingProof ? undefined : () => setActiveTxProofModal(null)}
            className="fixed inset-0 bg-abyssal/50 cursor-default"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="tx-qris-modal-title"
            className="relative z-10 w-full max-w-md rounded-lg border border-border-subtle bg-surface p-5 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h3 id="tx-qris-modal-title" className="text-base font-bold text-abyssal">
                {t(lang, 'qrisModalTitle')} ({activeTxProofModal.receiptNo})
              </h3>
              <button
                type="button"
                onClick={() => setActiveTxProofModal(null)}
                aria-label={t(lang, 'close')}
                className="min-h-[34px] min-w-[34px] rounded border border-border-subtle text-sm font-bold text-ink-muted"
              >
                ×
              </button>
            </div>
            {activeTxProofModal.qrisProofUrl ? (
              <div className="space-y-3">
                <MediaImage
                  src={activeTxProofModal.qrisProofUrl}
                  alt={`Bukti QRIS ${activeTxProofModal.receiptNo}`}
                  width={400}
                  height={400}
                  className="w-full max-h-[380px] rounded-md object-contain border border-border-subtle bg-canvas"
                />
                <button
                  type="button"
                  onClick={() => setActiveTxProofModal(null)}
                  className="w-full min-h-[40px] rounded-md bg-abyssal text-xs font-semibold text-white"
                >
                  {t(lang, 'close')}
                </button>
              </div>
            ) : (
              <form onSubmit={handleSaveProof} className="space-y-4">
                <QrisProofUpload
                  label={t(lang, 'uploadQrisPhoto')}
                  value={pendingProofWebp}
                  onChange={setPendingProofWebp}
                  lang={lang}
                  idPrefix="modal-tx-qris"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTxProofModal(null)}
                    className="min-h-[40px] rounded-md border border-border-subtle px-4 text-xs font-semibold text-abyssal"
                  >
                    {t(lang, 'cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={savingProof || !pendingProofWebp}
                    className="min-h-[40px] rounded-md bg-brand-primary px-4 text-xs font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
                  >
                    {savingProof ? t(lang, 'saving') : t(lang, 'saveProof')}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      ) : null}

      <DeleteOrRequestModal
        item={deleteTarget}
        isOwner={isOwner}
        onClose={() => setDeleteTarget(null)}
        onSuccess={async (msg) => {
          setStatusMessage(msg)
          await onRefresh()
        }}
      />
    </div>
  )
}
