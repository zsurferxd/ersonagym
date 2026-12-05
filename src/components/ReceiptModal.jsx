import { useEffect, useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { formatWaReceiptMessage } from '../repositories/settingsRepo'
import { buildWhatsAppUrl, formatDateTime, formatRupiah } from '../utils/formatters'
import { t } from '../utils/i18n'

export function ReceiptModal({
  transaction,
  lang = 'id',
  onClose,
  onConfirm,
  defaultWhatsappPhone = '',
  waTemplate = '',
  memberCardUrl = '',
}) {
  const waInputId = useId()
  const [waPhone, setWaPhone] = useState(() => defaultWhatsappPhone || '')
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !confirming) onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, confirming])

  if (!transaction) return null

  const receiptCode = transaction.receiptNo || t(lang, 'draftReceiptNo')
  const timestamp = transaction.createdAt ? formatDateTime(transaction.createdAt) : '-'

  const handleConfirm = async () => {
    if (!onConfirm) return
    setConfirming(true)
    setError('')
    try {
      await onConfirm()
    } catch (err) {
      setError(err.message || 'Gagal menyimpan transaksi.')
    } finally {
      setConfirming(false)
    }
  }

  const handleSendWa = () => {
    const discountAmount = Number(transaction.discountAmount || 0)
    const itemLinesList = (transaction.items || []).map(
      (i) => `-${i.name} x${i.qty}: ${formatRupiah(i.price * i.qty)}`
    )
    if (discountAmount > 0) {
      itemLinesList.push(`-Diskon: -${formatRupiah(discountAmount)}`)
    }
    const itemLines = itemLinesList.join('\n')

    const msg = formatWaReceiptMessage({
      template: waTemplate,
      receiptNo: receiptCode,
      dateText: timestamp,
      customerName: transaction.customerName || 'Tamu',
      category: transaction.category,
      itemLines,
      totalText: formatRupiah(transaction.totalAmount),
      paymentMethod: transaction.paymentMethod,
      memberCardUrl,
    })

    const url = buildWhatsAppUrl(waPhone, msg)
    if (url) {
      window.open(url, '_blank', 'noopener,noreferrer')
    }
  }

  const printSheet = createPortal(
    <div id="receipt-print-sheet" className="hidden font-sans text-xs text-abyssal">
      <div className="text-center border-b border-dashed border-slate-400 pb-2 mb-2">
        <p className="text-sm font-extrabold tracking-[0.14em] uppercase">COSTA GYM</p>
        <p className="text-[10px] font-mono">{receiptCode}</p>
        <p className="text-[10px]">{timestamp}</p>
      </div>
      <div className="space-y-0.5 mb-2 text-[11px]">
        <p>Pelanggan: {transaction.customerName || 'Tamu'}</p>
        <p>Kategori: {transaction.category}</p>
        <p>Bayar: {transaction.paymentMethod}</p>
      </div>
      <div className="border-t border-b border-dashed border-slate-400 py-2 space-y-1">
        {(transaction.items || []).map((item, idx) => (
          <div key={idx} className="flex justify-between gap-2">
            <span>
              {item.name} x{item.qty}
            </span>
            <span className="font-mono tabular-nums">
              {formatRupiah(item.price * item.qty)}
            </span>
          </div>
        ))}
        {Number(transaction.discountAmount || 0) > 0 ? (
          <div className="flex justify-between gap-2 text-emerald-700">
            <span>Diskon</span>
            <span className="font-mono tabular-nums">
              -{formatRupiah(transaction.discountAmount)}
            </span>
          </div>
        ) : null}
      </div>
      <div className="flex justify-between font-bold text-sm pt-2">
        <span>Total</span>
        <span className="font-mono tabular-nums">{formatRupiah(transaction.totalAmount)}</span>
      </div>
      {memberCardUrl ? (
        <p className="text-[10px] mt-2 break-all">Kartu Digital: {memberCardUrl}</p>
      ) : null}
      <p className="text-center text-[10px] mt-4">{t(lang, 'receiptFooter')}</p>
    </div>,
    document.body
  )

  return (
    <>
      {printSheet}
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <button
          type="button"
          aria-label={t(lang, 'close')}
          onClick={confirming ? undefined : onClose}
          className="fixed inset-0 bg-abyssal/50 cursor-default"
        />

        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="receipt-modal-title"
          className="relative z-10 max-h-[calc(100dvh-2rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] w-full max-w-md overflow-y-auto overscroll-contain rounded-lg border border-border-subtle bg-surface shadow-xl"
        >
          <header className="flex items-center justify-between gap-3 border-b border-border-subtle px-4 py-3 sm:px-5 sm:py-4">
            <h2 id="receipt-modal-title" className="text-base font-bold text-abyssal">
              {onConfirm ? t(lang, 'receiptPreviewTitle') : t(lang, 'receiptSavedTitle')}
            </h2>
            <button
              type="button"
              disabled={confirming}
              onClick={onClose}
              aria-label={t(lang, 'close')}
              className="min-h-11 min-w-11 shrink-0 rounded border border-border-subtle text-sm font-bold text-ink-muted hover:text-abyssal hover:bg-surface-muted disabled:opacity-60 sm:min-h-9 sm:min-w-9"
            >
              ×
            </button>
          </header>

          <div className="space-y-4 p-3 sm:p-5">
            {error ? (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-semibold text-signal-danger">
                {error}
              </div>
            ) : null}

            <div className="rounded-md border border-border-subtle bg-canvas p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-border-subtle pb-3">
                <div>
                  <p className="text-xs font-extrabold tracking-[0.14em] text-abyssal uppercase">
                    COSTA GYM
                  </p>
                  <p className="font-mono text-xs text-ink-muted mt-0.5">{receiptCode}</p>
                </div>
                <div className="text-right">
                  <p className="text-xs font-semibold text-abyssal">
                    {transaction.category}
                  </p>
                  <p className="font-mono text-[11px] text-ink-muted tabular-nums">{timestamp}</p>
                </div>
              </div>

              <div className="flex justify-between gap-2 text-xs">
                <span className="text-ink-muted">{t(lang, 'customer')}</span>
                <span className="min-w-0 text-right font-semibold text-abyssal [overflow-wrap:anywhere]">
                  {transaction.customerName || 'Tamu'}
                </span>
              </div>

              <div className="border-t border-b border-border-subtle py-2.5 space-y-2">
                {(transaction.items || []).map((item, idx) => (
                  <div key={idx} className="flex items-start justify-between gap-2 text-xs">
                    <div>
                      <p className="font-medium text-abyssal [overflow-wrap:anywhere]">{item.name}</p>
                      <p className="font-mono text-[11px] text-ink-muted tabular-nums">
                        {item.qty} x {formatRupiah(item.price)}
                      </p>
                    </div>
                    <p className="font-mono font-semibold text-abyssal tabular-nums">
                      {formatRupiah(item.price * item.qty)}
                    </p>
                  </div>
                ))}
              </div>

              {Number(transaction.discountAmount || 0) > 0 ? (
                <div className="flex items-center justify-between text-xs font-semibold text-emerald-700">
                  <span>Diskon</span>
                  <span className="font-mono tabular-nums">
                    -{formatRupiah(transaction.discountAmount)}
                  </span>
                </div>
              ) : null}

              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-ink-muted">
                  {t(lang, 'paymentMethod')}: {transaction.paymentMethod}
                </span>
                <span className="font-mono text-base font-extrabold text-abyssal tabular-nums">
                  {formatRupiah(transaction.totalAmount)}
                </span>
              </div>

              {memberCardUrl ? (
                <div className="rounded border border-brand-border bg-brand-tint px-3 py-2 text-[11px] text-brand-primary-hover">
                  <p className="font-semibold">Link Kartu Member Otomatis Tersertakan:</p>
                  <p className="font-mono truncate mt-0.5">{memberCardUrl}</p>
                </div>
              ) : null}
            </div>

            {onConfirm ? (
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={confirming}
                  onClick={onClose}
                  className="flex-1 min-h-[44px] rounded-md border border-border-subtle bg-surface px-4 text-xs font-semibold text-abyssal hover:bg-surface-muted disabled:opacity-60"
                >
                  {t(lang, 'cancel')}
                </button>
                <button
                  type="button"
                  disabled={confirming}
                  onClick={handleConfirm}
                  className="flex-1 min-h-[44px] rounded-md bg-brand-primary px-4 text-xs font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
                >
                  {confirming ? t(lang, 'saving') : t(lang, 'save')}
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div>
                  <label htmlFor={waInputId} className="block text-xs font-semibold text-abyssal mb-1">
                    {t(lang, 'waPhoneOptional')}
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <input
                      id={waInputId}
                      type="tel"
                      value={waPhone}
                      onChange={(e) => setWaPhone(e.target.value)}
                      placeholder="0812..."
                      className="min-h-11 w-full min-w-0 rounded-md border border-border-subtle bg-surface px-3 font-mono text-base text-abyssal sm:w-auto sm:flex-1 sm:text-xs"
                    />
                    <button
                      type="button"
                      disabled={!waPhone.trim()}
                      onClick={handleSendWa}
                      className="min-h-11 w-full rounded-md bg-[#15803D] px-3.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50 sm:w-auto"
                    >
                      {t(lang, 'sendToWa')}
                    </button>
                  </div>
                </div>

                <div className="flex gap-2 pt-2 border-t border-border-subtle">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="flex-1 min-h-[42px] rounded-md border border-border-subtle bg-surface px-4 text-xs font-semibold text-abyssal hover:bg-surface-muted"
                  >
                    {t(lang, 'printReceipt')}
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="flex-1 min-h-[42px] rounded-md bg-brand-primary px-4 text-xs font-semibold text-white hover:bg-brand-primary-hover"
                  >
                    {t(lang, 'doneBtn')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
