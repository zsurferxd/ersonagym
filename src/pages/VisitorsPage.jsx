import { useMemo, useState } from 'react'
import { Calendar, Eye, Footprints, ImagePlus, Ticket, X } from 'lucide-react'
import QrisProofUpload from '../components/QrisProofUpload'
import { formatDate, formatRupiah, formatTime, getLocalDateKey } from '../utils/formatters'
import { t } from '../utils/i18n'

const PAYMENT_METHODS = ['Tunai', 'QRIS', 'Transfer']

const HISTORY_PRESETS = [
  { id: 'today', labelKey: 'today' },
  { id: 'week', labelKey: 'last7Days' },
  { id: 'month', labelKey: 'monthThis' },
  { id: 'custom', labelKey: 'customRange' },
]

export default function VisitorsPage({
  lang = 'id',
  allVisits,
  walkinPrice,
  onCreateWalkIn,
  onAttachVisitQris,
}) {
  const [visitorName, setVisitorName] = useState('')
  const [qty, setQty] = useState(1)
  const [paymentMethod, setPaymentMethod] = useState('Tunai')
  const [qrisProofWebp, setQrisProofWebp] = useState(null)

  const todayKey = getLocalDateKey(new Date().toISOString())
  const [preset, setPreset] = useState('today')
  const [startDate, setStartDate] = useState(todayKey)
  const [endDate, setEndDate] = useState(todayKey)

  const [qrisModalVisit, setQrisModalVisit] = useState(null)
  const [modalProofDraft, setModalProofDraft] = useState(null)
  const [zoomedImage, setZoomedImage] = useState(null)

  const applyPreset = (id) => {
    setPreset(id)
    const now = new Date()
    const end = getLocalDateKey(now.toISOString())
    if (id === 'today') {
      setStartDate(end)
      setEndDate(end)
    } else if (id === 'week') {
      const d = new Date(now)
      d.setDate(d.getDate() - 6)
      setStartDate(getLocalDateKey(d.toISOString()))
      setEndDate(end)
    } else if (id === 'month') {
      const first = new Date(now.getFullYear(), now.getMonth(), 1)
      setStartDate(getLocalDateKey(first.toISOString()))
      setEndDate(end)
    }
  }

  const filteredVisits = useMemo(() => {
    return allVisits.filter((v) => {
      const key = getLocalDateKey(v.visitedAt)
      return key >= startDate && key <= endDate
    })
  }, [allVisits, startDate, endDate])

  const filteredVisitorCount = useMemo(
    () => filteredVisits.reduce((sum, v) => sum + (v.qty || 1), 0),
    [filteredVisits]
  )

  const handleSubmit = (e) => {
    e.preventDefault()
    onCreateWalkIn(
      {
        visitorName,
        qty,
        paymentMethod,
        qrisProofWebp: paymentMethod === 'QRIS' ? qrisProofWebp : null,
      },
      () => {
        setVisitorName('')
        setQty(1)
        setQrisProofWebp(null)
      }
    )
  }

  const openQrisModal = (visit) => {
    setQrisModalVisit(visit)
    setModalProofDraft(visit.qrisProofWebp || null)
  }

  const handleSaveModalProof = () => {
    if (!qrisModalVisit) return
    onAttachVisitQris(qrisModalVisit.id, modalProofDraft)
    setQrisModalVisit(null)
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        {/* Form Catat Pengunjung Walk-in */}
        <section className="min-w-0 rounded-xl border border-[#E4E4E7] bg-white p-5 lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[#121512]">
              {t(lang, 'recordDailyVisitor')}
            </h2>
            <span className="rounded-md border border-[#E4E4E7] bg-[#FBFBFA] px-2.5 py-1 text-xs font-semibold text-[#121512] tabular-nums">
              {formatRupiah(walkinPrice)} {t(lang, 'perPerson')}
            </span>
          </div>

          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label
                  htmlFor="walkin-name"
                  className="mb-1 block text-xs font-medium text-[#52525B]"
                >
                  {t(lang, 'visitorNameOptional')}
                </label>
                <input
                  id="walkin-name"
                  type="text"
                  value={visitorName}
                  onChange={(e) => setVisitorName(e.target.value)}
                  placeholder="Pengunjung Harian"
                  className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] bg-white px-3 text-sm text-[#121512] placeholder:text-[#71717A]"
                />
              </div>

              <div>
                <label
                  htmlFor="walkin-qty"
                  className="mb-1 block text-xs font-medium text-[#52525B]"
                >
                  {t(lang, 'qty')}
                </label>
                <input
                  id="walkin-qty"
                  type="number"
                  min={1}
                  max={50}
                  value={qty}
                  onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))}
                  className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] bg-white px-3 text-sm text-[#121512] tabular-nums"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="walkin-payment"
                className="mb-1 block text-xs font-medium text-[#52525B]"
              >
                {t(lang, 'paymentMethod')}
              </label>
              <select
                id="walkin-payment"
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
                inputId="walkin-qris-upload"
                value={qrisProofWebp}
                onChange={setQrisProofWebp}
              />
            )}

            <div className="flex items-center justify-between rounded-lg bg-[#F4F4F5] px-4 py-3 text-sm">
              <span className="font-medium text-[#52525B]">{t(lang, 'total')}</span>
              <span className="font-bold text-[#121512] tabular-nums">
                {formatRupiah(walkinPrice * qty)}
              </span>
            </div>

            <button
              type="submit"
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#A84805] px-4 text-sm font-semibold text-white hover:bg-[#8C3B03]"
            >
              <Ticket className="h-4 w-4" aria-hidden="true" />
              {t(lang, 'save')}
            </button>
          </form>
        </section>

        {/* Riwayat Pengunjung (Hari Ini & Hari Sebelumnya) */}
        <section className="min-w-0 rounded-xl border border-[#E4E4E7] bg-white p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[#121512]">
              {t(lang, 'visitHistory')}
            </h2>
            <span className="inline-flex items-center gap-1.5 rounded-md border border-[#E4E4E7] bg-[#FBFBFA] px-3 py-1 text-xs font-semibold text-[#121512] tabular-nums">
              <Footprints className="h-3.5 w-3.5 text-[#A84805]" aria-hidden="true" />
              {filteredVisitorCount} {t(lang, 'recordedPeople')}
            </span>
          </div>

          <div className="mt-3 flex flex-col gap-2.5 border-b border-[#E4E4E7] pb-4">
            <div className="flex flex-wrap gap-2">
              {HISTORY_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyPreset(p.id)}
                  className={`min-h-[44px] rounded-lg border px-3 text-xs font-semibold transition-colors ${
                    preset === p.id
                      ? 'border-[#121512] bg-[#121512] text-white'
                      : 'border-[#E4E4E7] bg-white text-[#52525B] hover:bg-[#F4F4F5]'
                  }`}
                >
                  {t(lang, p.labelKey)}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Calendar className="h-4 w-4 text-[#52525B]" aria-hidden="true" />
              <input
                type="date"
                aria-label="Dari tanggal"
                value={startDate}
                max={endDate}
                onChange={(e) => {
                  setPreset('custom')
                  setStartDate(e.target.value)
                }}
                className="min-h-[44px] rounded-lg border border-[#E4E4E7] bg-[#FBFBFA] px-3 text-xs font-medium text-[#121512] tabular-nums"
              />
              <span className="text-xs text-[#52525B]">{t(lang, 'to')}</span>
              <input
                type="date"
                aria-label="Sampai tanggal"
                value={endDate}
                min={startDate}
                onChange={(e) => {
                  setPreset('custom')
                  setEndDate(e.target.value)
                }}
                className="min-h-[44px] rounded-lg border border-[#E4E4E7] bg-[#FBFBFA] px-3 text-xs font-medium text-[#121512] tabular-nums"
              />
            </div>
          </div>

          {filteredVisits.length === 0 ? (
            <div className="mt-4 rounded-lg border border-dashed border-[#E4E4E7] bg-[#FBFBFA] p-6 text-center text-sm text-[#52525B]">
              {t(lang, 'noVisitsInRange')}
            </div>
          ) : (
            <>
              <div className="mt-4 divide-y divide-[#E4E4E7] rounded-lg border border-[#E4E4E7] md:hidden">
                {filteredVisits.map((v) => (
                  <div key={v.id} className="space-y-2 p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-[#121512]">{v.visitorName}</p>
                        <p className="text-xs text-[#52525B] tabular-nums">
                          {formatDate(v.visitedAt)} {formatTime(v.visitedAt)} | {v.qty} org | {v.paymentMethod}
                        </p>
                      </div>
                      <p className="text-sm font-bold text-[#121512] tabular-nums">
                        {formatRupiah(v.totalAmount)}
                      </p>
                    </div>
                    {v.paymentMethod === 'QRIS' && (
                      <button
                        type="button"
                        onClick={() => openQrisModal(v)}
                        className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-[#FBFBFA] px-3 text-xs font-semibold text-[#121512]"
                      >
                        {v.qrisProofWebp ? (
                          <>
                            <Eye className="h-3.5 w-3.5 text-[#A84805]" aria-hidden="true" />
                            {t(lang, 'view')}
                          </>
                        ) : (
                          <>
                            <ImagePlus className="h-3.5 w-3.5 text-[#A84805]" aria-hidden="true" />
                            {t(lang, 'uploadProof')}
                          </>
                        )}
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="mt-4 hidden overflow-x-auto md:block">
                <table className="w-full min-w-[540px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#E4E4E7] text-xs font-semibold text-[#52525B]">
                      <th className="py-2.5 pr-4">{t(lang, 'time')}</th>
                      <th className="py-2.5 pr-4">{t(lang, 'name')}</th>
                      <th className="py-2.5 pr-4">{t(lang, 'qty')}</th>
                      <th className="py-2.5 pr-4">{t(lang, 'pay')}</th>
                      <th className="py-2.5 pr-4">{t(lang, 'total')}</th>
                      <th className="py-2.5 text-right">{t(lang, 'qrisProof')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E4E7]">
                    {filteredVisits.map((v) => (
                      <tr key={v.id}>
                        <td className="py-3 pr-4 text-xs text-[#52525B] tabular-nums">
                          <span className="block font-medium text-[#121512]">
                            {formatDate(v.visitedAt)}
                          </span>
                          <span>{formatTime(v.visitedAt)}</span>
                        </td>
                        <td className="py-3 pr-4 font-medium text-[#121512]">
                          {v.visitorName}
                        </td>
                        <td className="py-3 pr-4 tabular-nums">{v.qty} org</td>
                        <td className="py-3 pr-4 text-xs font-medium text-[#121512]">
                          {v.paymentMethod}
                        </td>
                        <td className="py-3 pr-4 font-semibold tabular-nums text-[#121512]">
                          {formatRupiah(v.totalAmount)}
                        </td>
                        <td className="py-3 text-right">
                          {v.paymentMethod === 'QRIS' ? (
                            <button
                              type="button"
                              onClick={() => openQrisModal(v)}
                              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-3 text-xs font-semibold text-[#121512] hover:bg-[#F4F4F5]"
                            >
                              {v.qrisProofWebp ? (
                                <>
                                  <Eye className="h-3.5 w-3.5 text-[#A84805]" aria-hidden="true" />
                                  {t(lang, 'view')}
                                </>
                              ) : (
                                <>
                                  <ImagePlus className="h-3.5 w-3.5 text-[#A84805]" aria-hidden="true" />
                                  Unggah Bukti
                                </>
                              )}
                            </button>
                          ) : (
                            <span className="text-xs text-[#71717A]">-</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </div>

      {/* Modal Preview / Unggah Bukti QRIS */}
      {qrisModalVisit && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Bukti Pembayaran QRIS"
          onClick={() => setQrisModalVisit(null)}
        >
          <div
            className="w-full max-w-sm rounded-xl border border-[#E4E4E7] bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3">
              <div>
                <h3 className="text-sm font-bold text-[#121512]">
                  {t(lang, 'qrisModalTitle')}
                </h3>
                <p className="text-xs text-[#52525B]">
                  {qrisModalVisit.visitorName} | {formatRupiah(qrisModalVisit.totalAmount)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQrisModalVisit(null)}
                aria-label="Tutup modal"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#52525B] hover:bg-[#F4F4F5]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <QrisProofUpload
              inputId="visit-history-qris"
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
                onClick={() => setQrisModalVisit(null)}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-lg border border-[#E4E4E7] bg-white px-4 text-xs font-semibold text-[#121512]"
              >
                {t(lang, 'close')}
              </button>
              <button
                type="button"
                onClick={handleSaveModalProof}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-lg bg-[#A84805] px-4 text-xs font-semibold text-white hover:bg-[#8C3B03]"
              >
                {t(lang, 'saveProof')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Lightbox Perbesar Foto */}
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
