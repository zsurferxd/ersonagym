import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { DeleteOrRequestModal } from '../components/DeleteOrRequestModal'
import { QrisProofViewer } from '../components/QrisProofViewer'
import { QrisProofUpload } from '../components/QrisProofUpload'
import { canDirectDeleteHistory } from '../repositories/authRepo'
import { resolveDayPricing } from '../repositories/settingsRepo'
import { visitRepo } from '../repositories/visitRepo'
import { formatDateTime, formatRupiah, reportStartKey } from '../utils/formatters'
import { t } from '../utils/i18n'
import { useHistoryBack } from '../utils/useHistoryBack'
import { useTodayKey } from '../utils/useTodayKey'

function getRangeKeys(preset, customStart, customEnd, todayKey) {
  if (preset === 'customRange') {
    return { startKey: customStart || todayKey, endKey: customEnd || todayKey }
  }
  return { startKey: reportStartKey(preset, todayKey), endKey: todayKey }
}

function QtyStepper({ id, value, min = 0, max = 50, onChange, label }) {
  const current = Math.max(min, Math.min(max, Math.round(Number(value) || 0)))
  const step = (delta) => onChange(String(Math.max(min, Math.min(max, current + delta))))
  return (
    <div className="flex items-stretch overflow-hidden rounded-md border border-border-subtle bg-surface">
      <button
        type="button"
        aria-label={`Kurangi ${label}`}
        onClick={() => step(-1)}
        disabled={current <= min}
        className="flex w-10 items-center justify-center text-xl font-bold text-abyssal hover:bg-brand-tint disabled:cursor-not-allowed disabled:opacity-40"
      >
        −
      </button>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^\d]/g, ''))}
        onFocus={(e) => e.target.select()}
        className="w-12 border-x border-border-subtle bg-transparent py-2 text-center font-mono text-base text-abyssal outline-none"
      />
      <button
        type="button"
        aria-label={`Tambah ${label}`}
        onClick={() => step(1)}
        disabled={current >= max}
        className="flex w-10 items-center justify-center text-xl font-bold text-abyssal hover:bg-brand-tint disabled:cursor-not-allowed disabled:opacity-40"
      >
        +
      </button>
    </div>
  )
}

export function VisitorsPage({
  lang = 'id',
  profile,
  settings,
  visits = [],
  onRefresh,
  onPreviewReceipt,
}) {
  const formId = useId()
  const todayKey = useTodayKey()
  const prevTodayRef = useRef(todayKey)
  const [visitorName, setVisitorName] = useState('')
  const [note, setNote] = useState('')
  const [qty, setQty] = useState(1)
  const [categoryQty, setCategoryQty] = useState({})
  const [discountInput, setDiscountInput] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('Tunai')
  const [qrisProofWebp, setQrisProofWebp] = useState(null)
  const [error, setError] = useState('')
  const [statusMessage, setStatusMessage] = useState('')

  const [preset, setPreset] = useState('today')
  const [customStart, setCustomStart] = useState(() => todayKey)
  const [customEnd, setCustomEnd] = useState(() => todayKey)

  useEffect(() => {
    const prevToday = prevTodayRef.current
    if (prevToday === todayKey) return
    prevTodayRef.current = todayKey
    setCustomStart((v) => (v === prevToday ? todayKey : v))
    setCustomEnd((v) => (v === prevToday ? todayKey : v))
  }, [todayKey])
  const [visitSearch, setVisitSearch] = useState('')
  const [visitDate, setVisitDate] = useState('')

  const [activeVisitProofModal, setActiveVisitProofModal] = useState(null)
  const [pendingProofWebp, setPendingProofWebp] = useState(null)
  const [savingProof, setSavingProof] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(null)

  useHistoryBack(
    Boolean(activeVisitProofModal),
    () => setActiveVisitProofModal(null),
    'visitor-qris'
  )
  useHistoryBack(Boolean(deleteTarget), () => setDeleteTarget(null), 'visitor-delete')


  useEffect(() => {
    if (!activeVisitProofModal) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape' && !savingProof) setActiveVisitProofModal(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [activeVisitProofModal, savingProof])

  const unitPrice = settings?.walkinPrice ?? 30000
  const pricing = useMemo(
    () => resolveDayPricing(settings?.pricingConfig, todayKey),
    [settings?.pricingConfig, todayKey]
  )
  const categories = pricing.categories
  const hasCategories = categories.length > 0
  const qtyFor = (id, index) =>
    categoryQty[id] !== undefined ? categoryQty[id] : index === 0 ? 1 : 0
  const setQtyFor = (id, raw) => {
    const next = Math.max(0, Math.min(50, Math.round(Number(raw) || 0)))
    setCategoryQty((prev) => ({ ...prev, [id]: next }))
  }
  const breakdown = categories
    .map((cat, index) => ({
      categoryId: cat.id,
      name: cat.name,
      qty: qtyFor(cat.id, index),
      price: pricing.prices[cat.id] ?? unitPrice,
    }))
    .filter((line) => line.qty > 0)
  const integerQty = Math.max(1, Math.round(Number(qty) || 1))
  const categoryQtyTotal = breakdown.reduce((sum, line) => sum + line.qty, 0)
  const categoryGross = breakdown.reduce((sum, line) => sum + line.qty * line.price, 0)
  const grossTotal = hasCategories ? categoryGross : integerQty * unitPrice
  const discountAmount = Math.min(
    grossTotal,
    Math.max(0, Math.round(Number(discountInput) || 0))
  )
  const totalAmount = Math.max(0, grossTotal - discountAmount)

  const { startKey, endKey } = useMemo(
    () => getRangeKeys(preset, customStart, customEnd, todayKey),
    [preset, customStart, customEnd, todayKey]
  )

  const filteredVisits = useMemo(() => {
    const base = visitDate
      ? visitRepo.getVisitsInRangeFromList(visits, visitDate, visitDate)
      : visitRepo.getVisitsInRangeFromList(visits, startKey, endKey)
    const q = visitSearch.trim().toLowerCase()
    if (!q) return base
    return base.filter(
      (v) =>
        (v.visitorName || '').toLowerCase().includes(q) ||
        (v.note || '').toLowerCase().includes(q) ||
        (v.recordedByName || '').toLowerCase().includes(q) ||
        (v.paymentMethod || '').toLowerCase().includes(q)
    )
  }, [visits, startKey, endKey, visitDate, visitSearch])

  const totalPeople = useMemo(
    () => filteredVisits.reduce((sum, v) => sum + (v.qty || 1), 0),
    [filteredVisits]
  )

  const handleSubmit = (e) => {
    e.preventDefault()
    setError('')
    setStatusMessage('')
    const count = hasCategories ? categoryQtyTotal : integerQty
    if (count < 1) {
      setError('Pilih minimal satu kategori pengunjung.')
      return
    }
    const labelName = visitorName.trim() || 'Pengunjung Harian'
    const gross = hasCategories ? categoryGross : integerQty * unitPrice
    const discount = Math.min(gross, Math.max(0, Math.round(Number(discountInput) || 0)))
    const finalTotal = Math.max(0, gross - discount)
    const receiptItems = hasCategories
      ? breakdown.map((line) => ({ name: line.name, qty: line.qty, price: line.price }))
      : [{ name: 'Tiket Harian Gym', qty: integerQty, price: unitPrice }]

    onPreviewReceipt({
      draftTransaction: {
        receiptNo: '',
        category: 'Tiket Harian',
        customerName: labelName,
        paymentMethod,
        discountAmount: discount,
        totalAmount: finalTotal,
        items: receiptItems,
      },
      onConfirm: async (requestId) => {
        const res = await visitRepo.createWalkIn({
          requestId,
          visitorName: labelName,
          note: note.trim(),
          qty: count,
          breakdown: hasCategories
            ? breakdown.map((line) => ({ categoryId: line.categoryId, qty: line.qty }))
            : null,
          paymentMethod,
          qrisProofWebp: ['QRIS', 'Transfer'].includes(paymentMethod) ? qrisProofWebp : null,
          discountAmount: discount,
        })
        setVisitorName('')
        setNote('')
        setQty(1)
        setCategoryQty({})
        setDiscountInput('')
        setPaymentMethod('Tunai')
        setQrisProofWebp(null)
        await onRefresh()
        return { transaction: res.transaction }
      },
    })
  }

  const handleSaveProofModal = async (e) => {
    e.preventDefault()
    if (!activeVisitProofModal || !pendingProofWebp) return
    setSavingProof(true)
    setError('')
    try {
      await visitRepo.attachQrisProof(activeVisitProofModal.id, pendingProofWebp)
      setActiveVisitProofModal(null)
      setPendingProofWebp(null)
      await onRefresh()
    } catch (err) {
      setError(err.message || 'Gagal mengunggah bukti QRIS.')
    } finally {
      setSavingProof(false)
    }
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
      {/* Left Form */}
      <section className="xl:col-span-4 rounded-lg border border-border-subtle bg-surface p-5 h-fit space-y-4">
        <div className="flex items-center justify-between border-b border-border-subtle pb-3">
          <h2 className="text-base font-bold text-abyssal">{t(lang, 'recordDailyVisitor')}</h2>
          <span className="font-mono text-xs font-semibold text-brand-primary-hover tabular-nums">
            {hasCategories ? pricing.label : `${formatRupiah(unitPrice)} ${t(lang, 'perPerson')}`}
          </span>
        </div>

        {error ? (
          <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-signal-danger">
            {error}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor={`${formId}-name`} className="block text-xs font-semibold text-abyssal mb-1">
              {t(lang, 'visitorNameOptional')}
            </label>
            <input
              id={`${formId}-name`}
              type="text"
              value={visitorName}
              onChange={(e) => setVisitorName(e.target.value)}
              placeholder="Pengunjung Harian"
              className="w-full min-h-[42px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
            />
          </div>

          {hasCategories ? (
            <div className="space-y-2">
              {categories.map((cat, index) => (
                <div
                  key={cat.id}
                  className="flex items-center justify-between gap-3 rounded-md border border-border-subtle bg-canvas px-3 py-2"
                >
                  <div>
                    <p className="text-sm font-semibold text-abyssal">{cat.name}</p>
                    <p className="font-mono text-[11px] text-ink-muted tabular-nums">
                      {formatRupiah(pricing.prices[cat.id] ?? unitPrice)} / orang
                    </p>
                  </div>
                  <QtyStepper
                    value={qtyFor(cat.id, index)}
                    min={0}
                    max={50}
                    label={`jumlah ${cat.name}`}
                    onChange={(raw) => setQtyFor(cat.id, raw)}
                  />
                </div>
              ))}
              <p className="text-right text-[11px] font-semibold text-ink-muted">
                {categoryQtyTotal} orang
              </p>
            </div>
          ) : (
            <div>
              <label htmlFor={`${formId}-qty`} className="block text-xs font-semibold text-abyssal mb-1">
                {t(lang, 'qty')}
              </label>
              <QtyStepper
                id={`${formId}-qty`}
                value={qty}
                min={1}
                max={50}
                label={t(lang, 'qty')}
                onChange={setQty}
              />
            </div>
          )}

          <div>
            <label htmlFor={`${formId}-pay`} className="block text-xs font-semibold text-abyssal mb-1">
              {t(lang, 'paymentMethod')}
            </label>
            <select
              id={`${formId}-pay`}
              value={paymentMethod}
              onChange={(e) => {
                setPaymentMethod(e.target.value)
                if (!['QRIS', 'Transfer'].includes(e.target.value)) setQrisProofWebp(null)
              }}
              className="w-full min-h-[42px] rounded-md border border-border-subtle bg-surface px-3 text-sm font-medium text-abyssal"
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
              idPrefix="visitor-qris"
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
              className="w-full min-h-[42px] rounded-md border border-border-subtle bg-surface px-3 font-mono text-sm text-abyssal"
            />
          </div>

          <div>
            <label htmlFor={`${formId}-note`} className="block text-xs font-semibold text-abyssal mb-1">
              Keterangan (opsional)
            </label>
            <input
              id={`${formId}-note`}
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Contoh: Tamu warga, promo, bawa teman..."
              className="w-full min-h-[42px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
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
                {formatRupiah(totalAmount)}
              </span>
            </div>
          </div>

          <button
            type="submit"
            className="w-full min-h-[44px] rounded-md bg-brand-primary px-4 text-sm font-semibold text-white hover:bg-brand-primary-hover transition-colors"
          >
            {t(lang, 'record')} &amp; {t(lang, 'receipt')}
          </button>
        </form>
      </section>

      {/* Right Visit History */}
      <section className="xl:col-span-8 rounded-lg border border-border-subtle bg-surface overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-abyssal">{t(lang, 'visitHistory')}</h2>
            <p className="font-mono text-xs text-ink-muted mt-0.5 tabular-nums">
              {totalPeople} {t(lang, 'recordedPeople')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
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
          </div>
        </div>

        {statusMessage ? (
          <div
            role="status"
            className="mx-5 mt-4 rounded border border-emerald-200 bg-[#F0FDF4] px-3.5 py-2.5 text-xs font-semibold text-signal-success"
          >
            {statusMessage}
          </div>
        ) : null}

        {preset === 'customRange' && !visitDate ? (
          <div className="flex flex-wrap items-center gap-2 border-b border-border-subtle bg-canvas px-5 py-2.5 text-xs">
            <input
              type="date"
              aria-label="Tanggal mulai"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="min-h-[34px] rounded border border-border-subtle bg-white px-2.5 font-mono text-abyssal"
            />
            <span className="text-ink-muted">{t(lang, 'to')}</span>
            <input
              type="date"
              aria-label="Tanggal akhir"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="min-h-[34px] rounded border border-border-subtle bg-white px-2.5 font-mono text-abyssal"
            />
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2 border-b border-border-subtle bg-canvas px-5 py-2.5">
          <input
            type="search"
            aria-label="Cari nama pengunjung"
            value={visitSearch}
            onChange={(e) => setVisitSearch(e.target.value)}
            placeholder="Cari nama pengunjung, keterangan, atau staf..."
            className="w-full sm:w-64 min-h-[36px] rounded-md border border-border-subtle bg-white px-3 text-xs text-abyssal"
          />
          <input
            type="date"
            aria-label="Cari berdasarkan tanggal"
            value={visitDate}
            onChange={(e) => setVisitDate(e.target.value)}
            className="min-h-[36px] rounded-md border border-border-subtle bg-white px-2.5 font-mono text-xs text-abyssal"
          />
          {visitSearch || visitDate ? (
            <button
              type="button"
              onClick={() => {
                setVisitSearch('')
                setVisitDate('')
              }}
              className="min-h-[36px] rounded-md border border-border-subtle bg-white px-3 text-xs font-semibold text-ink-muted hover:text-abyssal"
            >
              Reset
            </button>
          ) : null}
        </div>

        {filteredVisits.length === 0 ? (
          <p className="p-8 text-sm text-ink-muted text-center">{t(lang, 'noVisitsInRange')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-border-subtle bg-canvas text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  <th className="py-3 px-4">{t(lang, 'time')}</th>
                  <th className="py-3 px-4">{t(lang, 'name')}</th>
                  <th className="py-3 px-4">Keterangan</th>
                  <th className="py-3 px-4">{t(lang, 'qty')}</th>
                  <th className="py-3 px-4">{t(lang, 'total')}</th>
                  <th className="py-3 px-4">{t(lang, 'pay')}</th>
                  <th className="py-3 px-4">Dicatat Oleh</th>
                  <th className="py-3 px-4 text-right">{t(lang, 'actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle text-xs">
                {filteredVisits.map((v) => (
                  <tr key={v.id} className="hover:bg-canvas/60">
                    <td className="py-3 px-4 font-mono text-ink-muted tabular-nums whitespace-nowrap">
                      {formatDateTime(v.visitedAt)}
                    </td>
                    <td className="py-3 px-4 font-semibold text-abyssal">
                      {v.visitorName}
                      {v.items?.length ? (
                        <p className="font-normal text-[11px] text-ink-muted">
                          {v.items.map((line) => `${line.qty} ${line.name}`).join(' · ')}
                        </p>
                      ) : null}
                    </td>
                    <td className="py-3 px-4 text-ink-muted max-w-[200px]">
                      {v.note ? (
                        <span className="text-abyssal break-words">{v.note}</span>
                      ) : (
                        <span className="text-ink-muted/60">-</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-abyssal tabular-nums">{v.qty}</td>
                    <td className="py-3 px-4 font-mono font-bold text-abyssal tabular-nums">
                      <div>{formatRupiah(v.totalAmount)}</div>
                      {Number(v.discountAmount || 0) > 0 ? (
                        <span className="mt-1 inline-block rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                          Diskon -{formatRupiah(v.discountAmount)}
                        </span>
                      ) : null}
                    </td>
                    <td className="py-3 px-4">
                      <span className="rounded bg-canvas px-2 py-0.5 font-semibold text-abyssal border border-border-subtle">
                        {v.paymentMethod}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-ink-muted">
                      {v.recordedByName || 'Staf Costa Gym'}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {['QRIS', 'Transfer'].includes(v.paymentMethod) ? (
                          <button
                            type="button"
                            onClick={() => {
                              setPendingProofWebp(null)
                              setActiveVisitProofModal(v)
                            }}
                            className={`min-h-[30px] rounded px-2.5 text-[11px] font-semibold ${
                              v.qrisProofUrl
                                ? 'border border-brand-border bg-brand-tint text-brand-primary-hover'
                                : 'border border-border-subtle bg-surface text-abyssal hover:bg-surface-muted'
                            }`}
                          >
                            {v.qrisProofUrl ? 'Bukti' : t(lang, 'uploadProof')}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteTarget({
                              targetType: 'visit',
                              targetId: v.id,
                              summary: `Pengunjung Harian: ${v.visitorName} (${v.qty}x · ${formatDateTime(v.visitedAt)})`,
                              amount: v.totalAmount,
                              recordedByName: v.recordedByName,
                              occurredAt: v.visitedAt,
                            })
                          }
                          className={`min-h-[30px] rounded border px-2.5 text-[11px] font-semibold ${
                            canDirectDeleteHistory(profile, v.visitedAt)
                              ? 'border-red-200 bg-surface text-signal-danger hover:bg-red-50'
                              : 'border-amber-300 bg-[#FEF3C7] text-[#92400E] hover:bg-amber-200'
                          }`}
                        >
                          {canDirectDeleteHistory(profile, v.visitedAt) ? t(lang, 'deleteBtn') : 'Ajukan Hapus'}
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

      {activeVisitProofModal?.qrisProofUrl ? (
        <QrisProofViewer
          src={activeVisitProofModal.qrisProofUrl}
          title={`Bukti Pembayaran (${activeVisitProofModal.visitorName})`}
          onClose={() => setActiveVisitProofModal(null)}
        />
      ) : activeVisitProofModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label={t(lang, 'close')}
            onClick={savingProof ? undefined : () => setActiveVisitProofModal(null)}
            className="fixed inset-0 bg-abyssal/50 cursor-default"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="visitor-qris-modal-title"
            className="relative z-10 w-full max-w-md rounded-lg border border-border-subtle bg-surface p-5 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h3 id="visitor-qris-modal-title" className="text-base font-bold text-abyssal">
                {t(lang, 'qrisModalTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setActiveVisitProofModal(null)}
                aria-label={t(lang, 'close')}
                className="min-h-[34px] min-w-[34px] rounded border border-border-subtle text-sm font-bold text-ink-muted"
              >
                ×
              </button>
            </div>

            <form onSubmit={handleSaveProofModal} className="space-y-4">
              <QrisProofUpload
                label={t(lang, 'uploadQrisPhoto')}
                value={pendingProofWebp}
                onChange={setPendingProofWebp}
                lang={lang}
                idPrefix="modal-visitor-qris"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setActiveVisitProofModal(null)}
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
