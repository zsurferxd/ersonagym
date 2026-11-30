import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { CheckCircle2, Printer, Send, X } from 'lucide-react'
import { formatDateTime, formatRupiah } from '../utils/formatters'
import { t } from '../utils/i18n'

export default function ReceiptModal({
  lang = 'id',
  transaction,
  draftReceipt = null,
  defaultPhone = '',
  onClose,
}) {
  const [savedTx, setSavedTx] = useState(null)
  const [phone, setPhone] = useState(draftReceipt?.phone || defaultPhone || '')

  const activeTx = transaction || (draftReceipt ? savedTx || draftReceipt.previewTransaction : null)
  const isDraft = Boolean(draftReceipt && !savedTx && !transaction)
  const justSaved = Boolean(draftReceipt && savedTx)

  useEffect(() => {
    if (!activeTx) return undefined
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [activeTx, onClose])

  if (!activeTx) return null

  const buildReceiptText = () => {
    const lines = [
      '*STRUK DIGITAL - ERSONA GYM*',
      `No. Struk: ${activeTx.receiptNo}`,
      `Tanggal: ${formatDateTime(activeTx.createdAt)}`,
      `Pelanggan: ${activeTx.customerName}`,
      `Metode Bayar: ${activeTx.paymentMethod}`,
      '--------------------------------',
      ...activeTx.items.map(
        (item) =>
          `${item.name} (${item.qty}x) = ${formatRupiah(item.price * item.qty)}`
      ),
      '--------------------------------',
      `*Total Bayar: ${formatRupiah(activeTx.totalAmount)}*`,
      '',
      'Terima kasih telah berolahraga di Ersona Gym.',
    ]
    return lines.join('\n')
  }

  const handleSendWhatsApp = () => {
    const cleanDigits = String(phone || '').replace(/\D/g, '')
    const normalized = cleanDigits
      ? cleanDigits.startsWith('0')
        ? `62${cleanDigits.slice(1)}`
        : cleanDigits.startsWith('62')
          ? cleanDigits
          : `62${cleanDigits}`
      : ''
    const url = normalized
      ? `https://wa.me/${normalized}?text=${encodeURIComponent(buildReceiptText())}`
      : `https://wa.me/?text=${encodeURIComponent(buildReceiptText())}`
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  const handleConfirmSave = () => {
    if (!draftReceipt?.onConfirm) return
    const confirmedTx = draftReceipt.onConfirm()
    if (confirmedTx) {
      setSavedTx(confirmedTx)
    }
  }

  const receiptCard = (
    <div className="rounded-lg border border-dashed border-[#D4D4D8] bg-[#FBFBFA] p-5 font-mono text-xs text-[#121512] print:border-[#121512] print:bg-white">
      <div className="mb-4 text-center">
        <img
          src="/logo.svg"
          alt="Logo Ersona Gym"
          className="mx-auto mb-2 h-9 w-9"
        />
        <p className="font-sans text-sm font-bold tracking-tight text-[#121512]">
          ERSONA GYM
        </p>
      </div>

      <div className="space-y-1 border-y border-dashed border-[#D4D4D8] py-3">
        <div className="flex justify-between gap-2">
          <span className="text-[#52525B]">{t(lang, 'receiptNo')}</span>
          <span className="font-medium tabular-nums">
            {isDraft ? t(lang, 'draftReceiptNo') : activeTx.receiptNo}
          </span>
        </div>
        <div className="flex justify-between gap-2">
          <span className="text-[#52525B]">{t(lang, 'time')}</span>
          <span className="tabular-nums">{formatDateTime(activeTx.createdAt)}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span className="text-[#52525B]">{t(lang, 'customer')}</span>
          <span className="text-right font-sans font-medium">
            {activeTx.customerName}
          </span>
        </div>
        <div className="flex justify-between gap-2">
          <span className="text-[#52525B]">{t(lang, 'pay')}</span>
          <span className="font-medium">{activeTx.paymentMethod}</span>
        </div>
      </div>

      <div className="space-y-2 py-3">
        {activeTx.items.map((item, idx) => (
          <div key={idx} className="flex items-start justify-between gap-3">
            <div className="font-sans">
              <p className="font-medium text-[#121512]">{item.name}</p>
              <p className="text-[11px] text-[#52525B] tabular-nums">
                {item.qty} x {formatRupiah(item.price)}
              </p>
            </div>
            <span className="shrink-0 font-medium tabular-nums">
              {formatRupiah(item.price * item.qty)}
            </span>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between border-t border-dashed border-[#D4D4D8] pt-3 font-sans text-sm font-bold">
        <span>{t(lang, 'total')}</span>
        <span className="tabular-nums text-[#A84805]">
          {formatRupiah(activeTx.totalAmount)}
        </span>
      </div>

      <p className="mt-4 text-center font-sans text-[11px] text-[#52525B]">
        {t(lang, 'receiptFooter')}
      </p>
    </div>
  )

  return (
    <>
      {!isDraft &&
        typeof document !== 'undefined' &&
        createPortal(
          <div id="receipt-print-sheet" className="hidden print:block">
            {receiptCard}
          </div>,
          document.body
        )}
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 print:hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="receipt-modal-title"
        onClick={onClose}
      >
        <div
          className="w-full max-w-md rounded-xl border border-[#E4E4E7] bg-white shadow-xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between border-b border-[#E4E4E7] px-5 py-4">
            <h2 id="receipt-modal-title" className="text-base font-semibold text-[#121512]">
              {t(lang, 'receiptPreviewTitle')}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup preview struk"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#52525B] hover:bg-[#F4F4F5] hover:text-[#121512]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          <div className="max-h-[70vh] overflow-y-auto p-5">
            {justSaved && (
              <div className="mb-4 flex items-center gap-2 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-3.5 py-2.5 text-xs font-semibold text-[#15803D]">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{draftReceipt?.successMessage || t(lang, 'visitorRecordedSuccess')}</span>
              </div>
            )}

            {receiptCard}

            {!isDraft && (
              <div className="mt-4">
                <label
                  htmlFor="wa-receipt-phone"
                  className="mb-1.5 block text-xs font-medium text-[#52525B]"
                >
                  {t(lang, 'waPhoneOptional')}
                </label>
                <input
                  id="wa-receipt-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Contoh: 081200000101"
                  className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] bg-white px-3 text-sm text-[#121512] placeholder:text-[#71717A] focus:border-[#A84805] focus:outline-none"
                />
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2.5 border-t border-[#E4E4E7] px-5 py-4 sm:flex-row">
            {isDraft ? (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-lg border border-[#E4E4E7] bg-white px-4 text-sm font-semibold text-[#121512] hover:bg-[#F4F4F5]"
                >
                  {t(lang, 'cancel')}
                </button>
                <button
                  type="button"
                  onClick={handleConfirmSave}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-lg bg-[#A84805] px-4 text-sm font-semibold text-white hover:bg-[#8C3B03]"
                >
                  {t(lang, 'save')}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg border border-[#E4E4E7] bg-white px-3 text-xs font-semibold text-[#121512] hover:bg-[#F4F4F5]"
                >
                  <Printer className="h-4 w-4" aria-hidden="true" />
                  {t(lang, 'printReceipt')}
                </button>
                <button
                  type="button"
                  onClick={handleSendWhatsApp}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg border border-[#E4E4E7] bg-white px-3 text-xs font-semibold text-[#121512] hover:bg-[#F4F4F5]"
                >
                  <Send className="h-4 w-4 text-[#A84805]" aria-hidden="true" />
                  {t(lang, 'sendToWa')}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-[#121512] px-4 text-xs font-semibold text-white hover:bg-zinc-800"
                >
                  {t(lang, 'doneBtn')}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
