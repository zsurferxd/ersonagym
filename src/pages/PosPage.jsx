import { useMemo, useState } from 'react'
import { Eye, ImagePlus, Minus, Plus, Receipt, Trash2, X } from 'lucide-react'
import QrisProofUpload from '../components/QrisProofUpload'
import { formatRupiah, formatTime } from '../utils/formatters'
import { t, translateCategory } from '../utils/i18n'

const PAYMENT_METHODS = ['Tunai', 'QRIS', 'Transfer']

export default function PosPage({
  lang = 'id',
  catalog,
  transactions,
  onAddMenu,
  onCheckoutPos,
  onViewReceipt,
  onAttachTxQris,
}) {
  const [cart, setCart] = useState([])
  const [customerName, setCustomerName] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('Tunai')
  const [qrisProofWebp, setQrisProofWebp] = useState(null)
  const [qrisModalTx, setQrisModalTx] = useState(null)
  const [modalProofDraft, setModalProofDraft] = useState(null)
  const [zoomedImage, setZoomedImage] = useState(null)

  // Add new menu item state
  const [showAddMenu, setShowAddMenu] = useState(false)
  const [newMenuName, setNewMenuName] = useState('')
  const [newMenuCategory, setNewMenuCategory] = useState('Minuman')
  const [newMenuPrice, setNewMenuPrice] = useState('')

  const totalAmount = useMemo(
    () => cart.reduce((sum, item) => sum + item.price * item.qty, 0),
    [cart]
  )

  const addToCart = (item) => {
    setCart((prev) => {
      const existing = prev.find((c) => c.id === item.id)
      if (existing) {
        return prev.map((c) => (c.id === item.id ? { ...c, qty: c.qty + 1 } : c))
      }
      return [...prev, { ...item, qty: 1 }]
    })
  }

  const updateQty = (id, delta) => {
    setCart((prev) =>
      prev
        .map((c) => (c.id === id ? { ...c, qty: c.qty + delta } : c))
        .filter((c) => c.qty > 0)
    )
  }

  const handleAddMenuSubmit = (e) => {
    e.preventDefault()
    if (!newMenuName.trim() || !newMenuPrice) return
    onAddMenu({
      name: newMenuName,
      category: newMenuCategory,
      price: Number(newMenuPrice) || 0,
    })
    setNewMenuName('')
    setNewMenuPrice('')
    setShowAddMenu(false)
  }

  const handleCheckout = (e) => {
    e.preventDefault()
    if (cart.length === 0) return
    onCheckoutPos(
      {
        customerName: customerName.trim() || 'Pelanggan',
        paymentMethod,
        qrisProofWebp: paymentMethod === 'QRIS' ? qrisProofWebp : null,
        items: cart.map((c) => ({ name: c.name, qty: c.qty, price: c.price })),
      },
      () => {
        setCart([])
        setCustomerName('')
        setQrisProofWebp(null)
      }
    )
  }

  const recentTransactions = transactions.slice(0, 12)

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        {/* Menu Belanja */}
        <section className="min-w-0 rounded-xl border border-[#E4E4E7] bg-white p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[#121512]">{t(lang, 'menuList')}</h2>
            <button
              type="button"
              onClick={() => setShowAddMenu((prev) => !prev)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-3.5 text-xs font-semibold text-[#121512] hover:bg-[#F4F4F5]"
            >
              <Plus className="h-4 w-4 text-[#A84805]" aria-hidden="true" />
              <span>{t(lang, 'addMenu')}</span>
            </button>
          </div>

          {showAddMenu && (
            <form
              onSubmit={handleAddMenuSubmit}
              className="mt-4 grid gap-3 rounded-xl border border-[#E4E4E7] bg-[#FBFBFA] p-4 sm:grid-cols-3"
            >
              <div>
                <label htmlFor="menu-name" className="mb-1 block text-xs font-medium text-[#52525B]">
                  {t(lang, 'itemName')}
                </label>
                <input
                  id="menu-name"
                  type="text"
                  required
                  value={newMenuName}
                  onChange={(e) => setNewMenuName(e.target.value)}
                  placeholder="Creatine Sachet"
                  className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] bg-white px-3 text-sm text-[#121512]"
                />
              </div>
              <div>
                <label htmlFor="menu-category" className="mb-1 block text-xs font-medium text-[#52525B]">
                  {t(lang, 'category')}
                </label>
                <input
                  id="menu-category"
                  type="text"
                  value={newMenuCategory}
                  onChange={(e) => setNewMenuCategory(e.target.value)}
                  placeholder="Minuman / Suplemen"
                  className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] bg-white px-3 text-sm text-[#121512]"
                />
              </div>
              <div>
                <label htmlFor="menu-price" className="mb-1 block text-xs font-medium text-[#52525B]">
                  {t(lang, 'priceRp')}
                </label>
                <input
                  id="menu-price"
                  type="number"
                  min={0}
                  step={1}
                  required
                  value={newMenuPrice}
                  onChange={(e) => setNewMenuPrice(e.target.value)}
                  placeholder="15000"
                  className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] bg-white px-3 text-sm text-[#121512] tabular-nums"
                />
              </div>
              <div className="flex justify-end gap-2 sm:col-span-3">
                <button
                  type="button"
                  onClick={() => setShowAddMenu(false)}
                  className="inline-flex min-h-[44px] items-center rounded-lg border border-[#E4E4E7] bg-white px-3.5 text-xs font-semibold text-[#121512]"
                >
                  {t(lang, 'cancel')}
                </button>
                <button
                  type="submit"
                  className="inline-flex min-h-[44px] items-center rounded-lg bg-[#A84805] px-4 text-xs font-semibold text-white hover:bg-[#8C3B03]"
                >
                  {t(lang, 'saveMenu')}
                </button>
              </div>
            </form>
          )}

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {catalog.map((item) => (
              <div
                key={item.id}
                className="flex flex-col justify-between rounded-xl border border-[#E4E4E7] bg-[#FBFBFA] p-4"
              >
                <div>
                  <span className="inline-block rounded border border-[#E4E4E7] bg-white px-2 py-0.5 text-[11px] font-medium text-[#52525B]">
                    {item.category}
                  </span>
                  <h3 className="mt-2 text-sm font-bold text-[#121512]">{item.name}</h3>
                  <p className="mt-1 text-base font-bold text-[#A84805] tabular-nums">
                    {formatRupiah(item.price)}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => addToCart(item)}
                  className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-3 text-xs font-semibold text-[#121512] hover:border-[#A84805] hover:bg-[#FFF7ED] hover:text-[#A84805]"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  {t(lang, 'add')}
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* Keranjang */}
        <section className="min-w-0 rounded-xl border border-[#E4E4E7] bg-white p-5 lg:col-span-5">
          <h2 className="text-base font-semibold text-[#121512]">{t(lang, 'cart')}</h2>

          <form onSubmit={handleCheckout} className="mt-4 space-y-4">
            {cart.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[#E4E4E7] bg-[#FBFBFA] p-6 text-center text-xs text-[#52525B]">
                {t(lang, 'emptyCart')}
              </div>
            ) : (
              <ul className="divide-y divide-[#E4E4E7] rounded-lg border border-[#E4E4E7] bg-[#FBFBFA]">
                {cart.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-3 p-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#121512]">
                        {item.name}
                      </p>
                      <p className="text-xs text-[#52525B] tabular-nums">
                        {formatRupiah(item.price)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => updateQty(item.id, -1)}
                        aria-label={`Kurangi ${item.name}`}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#E4E4E7] bg-white text-[#121512] hover:bg-[#F4F4F5]"
                      >
                        {item.qty === 1 ? (
                          <Trash2 className="h-4 w-4 text-red-700" aria-hidden="true" />
                        ) : (
                          <Minus className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                      <span className="w-7 text-center text-sm font-bold tabular-nums">
                        {item.qty}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateQty(item.id, 1)}
                        aria-label={`Tambah ${item.name}`}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#E4E4E7] bg-white text-[#121512] hover:bg-[#F4F4F5]"
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <div>
              <label htmlFor="pos-customer" className="mb-1 block text-xs font-medium text-[#52525B]">
                {t(lang, 'customerOptional')}
              </label>
              <input
                id="pos-customer"
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder={t(lang, 'customer')}
                className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] bg-white px-3 text-sm text-[#121512] placeholder:text-[#71717A]"
              />
            </div>

            <div>
              <label htmlFor="pos-payment" className="mb-1 block text-xs font-medium text-[#52525B]">
                {t(lang, 'paymentMethod')}
              </label>
              <select
                id="pos-payment"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] bg-white px-3 text-sm text-[#121512]"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm} value={pm}>
                    {pm}
                  </option>
                ))}
              </select>
            </div>

            {paymentMethod === 'QRIS' && (
              <QrisProofUpload
                inputId="pos-qris-upload"
                value={qrisProofWebp}
                onChange={setQrisProofWebp}
              />
            )}

            <div className="flex items-center justify-between rounded-lg bg-[#121512] px-4 py-3 text-white">
              <span className="text-sm font-medium text-zinc-300">Total</span>
              <span className="text-lg font-bold tabular-nums">{formatRupiah(totalAmount)}</span>
            </div>

            <button
              type="submit"
              disabled={cart.length === 0}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#A84805] px-4 text-sm font-semibold text-white hover:bg-[#8C3B03] disabled:bg-zinc-300 disabled:text-zinc-500"
            >
              <Receipt className="h-4 w-4" aria-hidden="true" />
              {t(lang, 'save')}
            </button>
          </form>
        </section>
      </div>

      {/* Riwayat Transaksi */}
      <section className="rounded-xl border border-[#E4E4E7] bg-white p-5">
        <h2 className="text-base font-semibold text-[#121512]">{t(lang, 'txHistory')}</h2>

        <div className="mt-4 divide-y divide-[#E4E4E7] rounded-lg border border-[#E4E4E7] md:hidden">
          {recentTransactions.map((tx) => (
            <div key={tx.id} className="space-y-2.5 p-3.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-mono text-[11px] font-semibold text-[#52525B] tabular-nums">
                    {tx.receiptNo} | {formatTime(tx.createdAt)}
                  </p>
                  <p className="text-sm font-semibold text-[#121512]">{tx.customerName}</p>
                  <p className="text-xs text-[#52525B]">
                    {translateCategory(lang, tx.category)} | {tx.paymentMethod}
                  </p>
                </div>
                <p className="text-sm font-bold text-[#121512] tabular-nums">
                  {formatRupiah(tx.totalAmount)}
                </p>
              </div>
              <div className="flex gap-2">
                {tx.paymentMethod === 'QRIS' && (
                  <button
                    type="button"
                    onClick={() => {
                      setQrisModalTx(tx)
                      setModalProofDraft(tx.qrisProofWebp || null)
                    }}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1 rounded-lg border border-[#E4E4E7] bg-[#FBFBFA] px-3 text-xs font-semibold text-[#121512]"
                  >
                    {tx.qrisProofWebp ? (
                      <>
                        <Eye className="h-3.5 w-3.5 text-[#A84805]" aria-hidden="true" />
                        QRIS
                      </>
                    ) : (
                      <>
                        <ImagePlus className="h-3.5 w-3.5 text-[#A84805]" aria-hidden="true" />
                        {t(lang, 'uploadProof')}
                      </>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onViewReceipt(tx)}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-3 text-xs font-semibold text-[#121512]"
                >
                  <Receipt className="h-3.5 w-3.5 text-[#A84805]" aria-hidden="true" />
                  {t(lang, 'receipt')}
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-4 hidden overflow-x-auto md:block">
          <table className="w-full min-w-[660px] text-left text-sm">
            <thead>
              <tr className="border-b border-[#E4E4E7] text-xs font-semibold text-[#52525B]">
                <th className="py-2.5 pr-4">{t(lang, 'receiptNo')}</th>
                <th className="py-2.5 pr-4">{t(lang, 'customer')}</th>
                <th className="py-2.5 pr-4">{t(lang, 'category')}</th>
                <th className="py-2.5 pr-4">{t(lang, 'pay')}</th>
                <th className="py-2.5 pr-4">{t(lang, 'total')}</th>
                <th className="py-2.5 pr-4">{t(lang, 'time')}</th>
                <th className="py-2.5 text-right">{t(lang, 'actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E4E7]">
              {recentTransactions.map((tx) => (
                <tr key={tx.id}>
                  <td className="py-3 pr-4 font-mono text-xs font-semibold text-[#121512] tabular-nums">
                    {tx.receiptNo}
                  </td>
                  <td className="py-3 pr-4 font-medium text-[#121512]">{tx.customerName}</td>
                  <td className="py-3 pr-4 text-xs text-[#52525B]">
                    {translateCategory(lang, tx.category)}
                  </td>
                  <td className="py-3 pr-4 text-xs font-medium text-[#121512]">
                    {tx.paymentMethod}
                  </td>
                  <td className="py-3 pr-4 font-semibold text-[#121512] tabular-nums">
                    {formatRupiah(tx.totalAmount)}
                  </td>
                  <td className="py-3 pr-4 text-xs text-[#52525B] tabular-nums">
                    {formatTime(tx.createdAt)}
                  </td>
                  <td className="py-3 text-right">
                    <div className="inline-flex items-center gap-2">
                      {tx.paymentMethod === 'QRIS' && (
                        <button
                          type="button"
                          onClick={() => {
                            setQrisModalTx(tx)
                            setModalProofDraft(tx.qrisProofWebp || null)
                          }}
                          className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-[#E4E4E7] bg-white px-3 text-xs font-semibold text-[#121512] hover:bg-[#F4F4F5]"
                        >
                          {tx.qrisProofWebp ? (
                            <>
                              <Eye className="h-3.5 w-3.5 text-[#A84805]" aria-hidden="true" />
                              QRIS
                            </>
                          ) : (
                            <>
                              <ImagePlus className="h-3.5 w-3.5 text-[#A84805]" aria-hidden="true" />
                              {t(lang, 'uploadProof')}
                            </>
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onViewReceipt(tx)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-3 text-xs font-semibold text-[#121512] hover:bg-[#F4F4F5]"
                      >
                        <Receipt className="h-3.5 w-3.5 text-[#A84805]" aria-hidden="true" />
                        {t(lang, 'receipt')}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {qrisModalTx && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Bukti Pembayaran QRIS"
          onClick={() => setQrisModalTx(null)}
        >
          <div
            className="w-full max-w-sm rounded-xl border border-[#E4E4E7] bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3">
              <div>
                <h3 className="text-sm font-bold text-[#121512]">Bukti Pembayaran QRIS</h3>
                <p className="text-xs text-[#52525B]">
                  {qrisModalTx.receiptNo} | {formatRupiah(qrisModalTx.totalAmount)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQrisModalTx(null)}
                aria-label="Tutup modal"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#52525B] hover:bg-[#F4F4F5]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <QrisProofUpload
              inputId="tx-history-qris"
              value={modalProofDraft}
              onChange={setModalProofDraft}
            />

            {modalProofDraft && (
              <button
                type="button"
                onClick={() => setZoomedImage(modalProofDraft)}
                className="mt-2 inline-flex min-h-[44px] w-full items-center justify-center rounded-lg border border-[#E4E4E7] bg-[#FBFBFA] text-xs font-semibold text-[#121512] hover:bg-[#F4F4F5]"
              >
                {t(lang, 'enlargePhoto')}
              </button>
            )}

            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setQrisModalTx(null)}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-lg border border-[#E4E4E7] bg-white px-4 text-xs font-semibold text-[#121512]"
              >
                {t(lang, 'close')}
              </button>
              <button
                type="button"
                onClick={() => {
                  onAttachTxQris(qrisModalTx.id, modalProofDraft)
                  setQrisModalTx(null)
                }}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-lg bg-[#A84805] px-4 text-xs font-semibold text-white hover:bg-[#8C3B03]"
              >
                {t(lang, 'saveProof')}
              </button>
            </div>
          </div>
        </div>
      )}

      {zoomedImage && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setZoomedImage(null)}
        >
          <button
            type="button"
            onClick={() => setZoomedImage(null)}
            aria-label="Tutup perbesaran foto"
            className="fixed top-4 right-4 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20"
          >
            <X className="h-6 w-6" aria-hidden="true" />
          </button>
          <img
            src={zoomedImage}
            alt="Bukti QRIS diperbesar"
            className="max-h-[90vh] max-w-[95vw] rounded-lg object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  )
}
