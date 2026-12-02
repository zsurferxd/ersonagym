import { useEffect, useId, useMemo, useState } from 'react'
import { hasStaffPermission } from '../repositories/authRepo'
import { shiftRepo } from '../repositories/shiftRepo'
import { formatDateTime, formatRupiah } from '../utils/formatters'
import { t } from '../utils/i18n'

const SHIFT_PRESETS = [
  { label: 'Pagi', timeRange: '07:00 - 15:00' },
  { label: 'Sore', timeRange: '14:00 - 22:00' },
  { label: 'Shift Manual', timeRange: '08:00 - 20:00' },
]

export function ShiftPage({
  lang = 'id',
  profile,
  activeShift,
  closedShifts = [],
  transactions = [],
  onRefresh,
}) {
  const formId = useId()
  const [cashierName, setCashierName] = useState(profile?.fullName || '')
  const [shiftLabel, setShiftLabel] = useState('Pagi')
  const [timeRange, setTimeRange] = useState('07:00 - 15:00')
  const [openingCash, setOpeningCash] = useState('200000')
  const [openingNotes, setOpeningNotes] = useState('')
  const [openingBusy, setOpeningBusy] = useState(false)

  const [actualCash, setActualCash] = useState('')
  const [closingNotes, setClosingNotes] = useState('')
  const [showConfirmClose, setShowConfirmClose] = useState(false)
  const [closingBusy, setClosingBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!showConfirmClose) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape' && !closingBusy) setShowConfirmClose(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showConfirmClose, closingBusy])

  const summary = useMemo(
    () => shiftRepo.computeShiftSummary(activeShift, transactions),
    [activeShift, transactions]
  )

  const parsedActual = actualCash === '' ? null : Math.max(0, Math.round(Number(actualCash) || 0))
  const variance =
    summary && parsedActual !== null ? parsedActual - summary.expectedCash : null

  const canViewHistory = hasStaffPermission(profile, 'view_shift_history')

  const handleOpenShift = async (e) => {
    e.preventDefault()
    setOpeningBusy(true)
    setError('')
    try {
      await shiftRepo.openShift({
        cashierName: cashierName.trim() || profile?.fullName || 'Karyawan',
        shiftLabel,
        timeRange,
        openingCash: Number(openingCash) || 0,
        notes: openingNotes,
      })
      setOpeningNotes('')
      await onRefresh()
    } catch (err) {
      setError(err.message || 'Gagal membuka shift.')
    } finally {
      setOpeningBusy(false)
    }
  }

  const handleConfirmCloseShift = async () => {
    if (!activeShift || !summary) return
    setClosingBusy(true)
    setError('')
    try {
      const actualVal = parsedActual !== null ? parsedActual : summary.expectedCash
      await shiftRepo.closeActiveShift({
        shiftId: activeShift.id,
        actualCash: actualVal,
        notes: closingNotes,
      })
      setShowConfirmClose(false)
      setActualCash('')
      setClosingNotes('')
      await onRefresh()
    } catch (err) {
      setError(err.message || 'Gagal menutup shift kasir.')
    } finally {
      setClosingBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      {error ? (
        <div
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-signal-danger"
        >
          {error}
        </div>
      ) : null}

      {!activeShift ? (
        <section className="max-w-xl rounded-lg border border-border-subtle bg-surface p-6 space-y-4">
          <h2 className="text-base font-bold text-abyssal">{t(lang, 'openShift')}</h2>
          <form onSubmit={handleOpenShift} className="space-y-4">
            <div>
              <label htmlFor={`${formId}-cashier`} className="block text-xs font-semibold text-abyssal mb-1">
                {t(lang, 'cashierName')}
              </label>
              <input
                id={`${formId}-cashier`}
                type="text"
                required
                value={cashierName}
                onChange={(e) => setCashierName(e.target.value)}
                className="w-full min-h-[42px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor={`${formId}-sched`} className="block text-xs font-semibold text-abyssal mb-1">
                  {t(lang, 'shiftSchedule')}
                </label>
                <select
                  id={`${formId}-sched`}
                  value={shiftLabel}
                  onChange={(e) => {
                    const preset = SHIFT_PRESETS.find((s) => s.label === e.target.value)
                    setShiftLabel(e.target.value)
                    if (preset) setTimeRange(preset.timeRange)
                  }}
                  className="w-full min-h-[42px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
                >
                  {SHIFT_PRESETS.map((s) => (
                    <option key={s.label} value={s.label}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor={`${formId}-range`} className="block text-xs font-semibold text-abyssal mb-1">
                  {t(lang, 'timeRange')}
                </label>
                <input
                  id={`${formId}-range`}
                  type="text"
                  required
                  value={timeRange}
                  onChange={(e) => setTimeRange(e.target.value)}
                  className="w-full min-h-[42px] rounded-md border border-border-subtle bg-surface px-3 font-mono text-sm text-abyssal"
                />
              </div>
            </div>

            <div>
              <label htmlFor={`${formId}-open-cash`} className="block text-xs font-semibold text-abyssal mb-1">
                {t(lang, 'openingCash')}
              </label>
              <input
                id={`${formId}-open-cash`}
                type="number"
                min={0}
                required
                value={openingCash}
                onChange={(e) => setOpeningCash(e.target.value)}
                className="w-full min-h-[42px] rounded-md border border-border-subtle bg-surface px-3 font-mono text-sm text-abyssal"
              />
            </div>

            <div>
              <label htmlFor={`${formId}-open-notes`} className="block text-xs font-semibold text-abyssal mb-1">
                {t(lang, 'notesOptional')}
              </label>
              <input
                id={`${formId}-open-notes`}
                type="text"
                value={openingNotes}
                onChange={(e) => setOpeningNotes(e.target.value)}
                className="w-full min-h-[42px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
              />
            </div>

            <button
              type="submit"
              disabled={openingBusy}
              className="w-full min-h-[44px] rounded-md bg-brand-primary px-4 text-sm font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
            >
              {openingBusy ? t(lang, 'saving') : t(lang, 'openShiftBtn')}
            </button>
          </form>
        </section>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          {/* Drawer Recap */}
          <section className="xl:col-span-7 rounded-lg border border-border-subtle bg-surface p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3">
              <div>
                <span className="inline-flex rounded bg-[#F0FDF4] px-2 py-0.5 text-[11px] font-bold text-[#15803D] border border-emerald-200">
                  {t(lang, 'activeShiftBadge')}
                </span>
                <h2 className="text-lg font-bold text-abyssal mt-1">
                  {activeShift.cashierName} - {activeShift.shiftLabel} ({activeShift.timeRange})
                </h2>
                <p className="font-mono text-xs text-ink-muted">
                  Dibuka: {formatDateTime(activeShift.openedAt)}
                </p>
              </div>
              <span className="font-mono text-xs font-semibold text-abyssal tabular-nums">
                {summary?.txCount || 0} {t(lang, 'transactions')}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-md border border-border-subtle bg-canvas p-3.5">
                <p className="text-xs text-ink-muted">{t(lang, 'initialDrawer')}</p>
                <p className="mt-1 font-mono text-base font-bold text-abyssal tabular-nums">
                  {formatRupiah(activeShift.openingCash)}
                </p>
              </div>
              <div className="rounded-md border border-border-subtle bg-canvas p-3.5">
                <p className="text-xs text-ink-muted">{t(lang, 'cashIn')}</p>
                <p className="mt-1 font-mono text-base font-bold text-abyssal tabular-nums">
                  {formatRupiah(summary?.cashTotal || 0)}
                </p>
              </div>
              <div className="rounded-md border border-brand-border bg-brand-tint p-3.5">
                <p className="text-xs font-semibold text-brand-primary-hover">
                  {t(lang, 'targetDrawer')}
                </p>
                <p className="mt-1 font-mono text-lg font-extrabold text-abyssal tabular-nums">
                  {formatRupiah(summary?.expectedCash || 0)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="rounded border border-border-subtle p-3">
                <p className="text-ink-muted">QRIS</p>
                <p className="mt-1 font-mono font-bold text-abyssal tabular-nums">
                  {formatRupiah(summary?.qrisTotal || 0)}
                </p>
              </div>
              <div className="rounded border border-border-subtle p-3">
                <p className="text-ink-muted">Transfer</p>
                <p className="mt-1 font-mono font-bold text-abyssal tabular-nums">
                  {formatRupiah(summary?.transferTotal || 0)}
                </p>
              </div>
              <div className="rounded border border-border-subtle p-3">
                <p className="text-ink-muted">{t(lang, 'dailyTicket')}</p>
                <p className="mt-1 font-mono font-bold text-abyssal tabular-nums">
                  {formatRupiah(summary?.byCategory?.tiketHarian?.total || 0)}
                </p>
              </div>
              <div className="rounded border border-border-subtle p-3">
                <p className="text-ink-muted">{t(lang, 'membership')} + POS</p>
                <p className="mt-1 font-mono font-bold text-abyssal tabular-nums">
                  {formatRupiah(
                    (summary?.byCategory?.membership?.total || 0) +
                      (summary?.byCategory?.belanja?.total || 0)
                  )}
                </p>
              </div>
            </div>
          </section>

          {/* Close Shift Panel */}
          <section className="xl:col-span-5 rounded-lg border border-border-subtle bg-surface p-5 space-y-4">
            <h2 className="text-base font-bold text-abyssal">{t(lang, 'closeCashier')}</h2>
            <div className="space-y-4">
              <div>
                <label htmlFor={`${formId}-actual`} className="block text-xs font-semibold text-abyssal mb-1">
                  {t(lang, 'actualCash')}
                </label>
                <input
                  id={`${formId}-actual`}
                  type="number"
                  min={0}
                  value={actualCash}
                  onChange={(e) => setActualCash(e.target.value)}
                  placeholder={String(summary?.expectedCash || 0)}
                  className="w-full min-h-[42px] rounded-md border border-border-subtle bg-surface px-3 font-mono text-sm text-abyssal"
                />
              </div>

              {variance !== null ? (
                <div className="flex items-center justify-between rounded-md border border-border-subtle bg-canvas px-3.5 py-2.5 text-xs">
                  <span className="font-semibold text-ink-muted">{t(lang, 'variance')}</span>
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      variance === 0
                        ? 'text-signal-success'
                        : variance > 0
                          ? 'text-[#92400E]'
                          : 'text-signal-danger'
                    }`}
                  >
                    {variance === 0
                      ? t(lang, 'exactMatch')
                      : `${variance > 0 ? `+${formatRupiah(variance)} (${t(lang, 'over')})` : `${formatRupiah(variance)} (${t(lang, 'short')})`}`}
                  </span>
                </div>
              ) : null}

              <div>
                <label htmlFor={`${formId}-close-notes`} className="block text-xs font-semibold text-abyssal mb-1">
                  {t(lang, 'handoverNotes')}
                </label>
                <textarea
                  id={`${formId}-close-notes`}
                  rows={3}
                  value={closingNotes}
                  onChange={(e) => setClosingNotes(e.target.value)}
                  className="w-full rounded-md border border-border-subtle bg-surface p-3 text-sm text-abyssal"
                />
              </div>

              <button
                type="button"
                onClick={() => setShowConfirmClose(true)}
                className="w-full min-h-[44px] rounded-md bg-abyssal px-4 text-sm font-semibold text-white hover:bg-abyssal-soft"
              >
                {t(lang, 'saveClosingReport')}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Closed Shifts Archive */}
      <section className="rounded-lg border border-border-subtle bg-surface overflow-hidden">
        <div className="border-b border-border-subtle px-5 py-4">
          <h2 className="text-base font-bold text-abyssal">{t(lang, 'closingHistory')}</h2>
        </div>

        {!canViewHistory ? (
          <p className="p-6 text-sm text-ink-muted">{t(lang, 'ownerOnlyArchive')}</p>
        ) : closedShifts.length === 0 ? (
          <p className="p-6 text-sm text-ink-muted">{t(lang, 'noClosedShifts')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-border-subtle bg-canvas text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  <th className="py-3 px-4">{t(lang, 'cashierName')}</th>
                  <th className="py-3 px-4">{t(lang, 'shiftSchedule')}</th>
                  <th className="py-3 px-4">Waktu Tutup</th>
                  <th className="py-3 px-4 text-right">{t(lang, 'targetDrawer')}</th>
                  <th className="py-3 px-4 text-right">{t(lang, 'actualCash')}</th>
                  <th className="py-3 px-4 text-right">{t(lang, 'variance')}</th>
                  <th className="py-3 px-4">{t(lang, 'notes')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle text-xs">
                {closedShifts.map((s) => (
                  <tr key={s.id} className="hover:bg-canvas/60">
                    <td className="py-3 px-4 font-bold text-abyssal">{s.cashierName}</td>
                    <td className="py-3 px-4">
                      {s.shiftLabel} ({s.timeRange})
                    </td>
                    <td className="py-3 px-4 font-mono text-ink-muted tabular-nums whitespace-nowrap">
                      {s.closedAt ? formatDateTime(s.closedAt) : '-'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatRupiah(s.expectedCash)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-abyssal tabular-nums">
                      {formatRupiah(s.actualCash || 0)}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono font-bold tabular-nums ${
                        (s.variance || 0) === 0
                          ? 'text-signal-success'
                          : (s.variance || 0) > 0
                            ? 'text-[#92400E]'
                            : 'text-signal-danger'
                      }`}
                    >
                      {formatRupiah(s.variance || 0)}
                    </td>
                    <td className="py-3 px-4 text-ink-muted">{s.notes || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {showConfirmClose ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label={t(lang, 'close')}
            onClick={closingBusy ? undefined : () => setShowConfirmClose(false)}
            className="fixed inset-0 bg-abyssal/50 cursor-default"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-close-shift-title"
            className="relative z-10 w-full max-w-sm rounded-lg border border-border-subtle bg-surface p-5 shadow-xl space-y-4"
          >
            <h3 id="confirm-close-shift-title" className="text-base font-bold text-abyssal">
              {t(lang, 'confirmCloseTitle')}
            </h3>
            <p className="text-sm text-ink-muted">
              Tutup shift <strong className="text-abyssal">{activeShift?.cashierName}</strong> dengan
              uang fisik aktual{' '}
              <span className="font-mono font-bold text-abyssal">
                {formatRupiah(parsedActual !== null ? parsedActual : summary?.expectedCash || 0)}
              </span>
              ?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={closingBusy}
                onClick={() => setShowConfirmClose(false)}
                className="min-h-[40px] rounded-md border border-border-subtle px-4 text-xs font-semibold text-abyssal"
              >
                {t(lang, 'checkAgain')}
              </button>
              <button
                type="button"
                disabled={closingBusy}
                onClick={handleConfirmCloseShift}
                className="min-h-[40px] rounded-md bg-brand-primary px-4 text-xs font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
              >
                {closingBusy ? t(lang, 'saving') : t(lang, 'confirmCloseBtn')}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
