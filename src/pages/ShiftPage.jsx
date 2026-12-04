import { useEffect, useId, useMemo, useState } from 'react'
import { hasStaffPermission } from '../repositories/authRepo'
import { isEarlyShiftCloseTime, shiftRepo } from '../repositories/shiftRepo'
import { formatDateTime, formatRupiah, formatTime } from '../utils/formatters'
import { t } from '../utils/i18n'

export function ShiftPage({
  lang = 'id',
  profile,
  activeShift,
  closedShifts = [],
  transactions = [],
  onRefresh,
}) {
  const formId = useId()
  const [openingCash, setOpeningCash] = useState('')
  const [openingBusy, setOpeningBusy] = useState(false)
  const [actualCash, setActualCash] = useState('')
  const [closingNotes, setClosingNotes] = useState('')
  const [showConfirmClose, setShowConfirmClose] = useState(false)
  const [closingBusy, setClosingBusy] = useState(false)
  const [closedSuccessMsg, setClosedSuccessMsg] = useState('')
  const [error, setError] = useState('')
  const [nowTick, setNowTick] = useState(() => new Date())

  useEffect(() => {
    const timer = setInterval(() => {
      setNowTick(new Date())
    }, 30000)
    return () => clearInterval(timer)
  }, [])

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
  const variance = summary && parsedActual !== null ? parsedActual - summary.expectedCash : null
  const isEarlyClose = isEarlyShiftCloseTime(nowTick)
  const canViewHistory = hasStaffPermission(profile, 'view_shift_history')

  const handleOpenShift = async (event) => {
    event.preventDefault()
    setOpeningBusy(true)
    setError('')
    setClosedSuccessMsg('')
    try {
      await shiftRepo.openShift(Number(openingCash))
      setOpeningCash('')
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
    setClosedSuccessMsg('')
    try {
      const actualVal = parsedActual !== null ? parsedActual : summary.expectedCash
      await shiftRepo.closeActiveShift({
        shiftId: activeShift.id,
        actualCash: actualVal,
        notes: closingNotes,
      })
      await onRefresh()
      setShowConfirmClose(false)
      setActualCash('')
      setClosingNotes('')
      setClosedSuccessMsg(
        'Laporan penutupan shift tersimpan.'
      )
    } catch (err) {
      setError(err.message || 'Gagal menutup shift.')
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

      {closedSuccessMsg ? (
        <div
          role="status"
          className="rounded-md border border-emerald-200 bg-[#F0FDF4] px-4 py-3 text-xs font-semibold text-signal-success"
        >
          {closedSuccessMsg}
        </div>
      ) : null}

      {!activeShift ? (
        <form onSubmit={handleOpenShift} className="max-w-md space-y-3 rounded-lg border border-border-subtle bg-surface p-5">
          <h2 className="text-lg font-bold text-abyssal">Buka shift</h2>
          <label htmlFor={`${formId}-opening`} className="block text-sm font-semibold">
            Kas awal di laci (Rp)
          </label>
          <input id={`${formId}-opening`} type="number" min="0" max="2147483647" step="1" required
            value={openingCash} onChange={(e) => setOpeningCash(e.target.value)}
            className="min-h-[44px] w-full rounded-md border border-border-subtle px-3 font-mono" />
          <button disabled={openingBusy} className="min-h-[44px] rounded-md bg-brand-primary px-4 text-sm font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60">
            {openingBusy ? t(lang, 'saving') : 'Buka shift'}
          </button>
        </form>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          {/* Active Continuous Shift Summary */}
          <section className="xl:col-span-7 rounded-lg border border-border-subtle bg-surface p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex rounded bg-[#F0FDF4] px-2 py-0.5 text-[11px] font-bold text-[#15803D] border border-emerald-200">
                    {t(lang, 'activeShiftBadge')}
                  </span>
                  <span className="rounded bg-canvas px-2 py-0.5 font-mono text-[11px] font-semibold text-abyssal border border-border-subtle">
                    {t(lang, 'shiftHoursBanner')}
                  </span>
                </div>
                <h2 className="text-lg font-bold text-abyssal mt-2">{t(lang, 'drawerRecap')}</h2>
                <p className="font-mono text-xs text-ink-muted mt-0.5">
                  {formatDateTime(activeShift.openedAt)} · Kas awal: {formatRupiah(activeShift.openingCash)}
                </p>
              </div>
              <span className="font-mono text-xs font-semibold text-abyssal tabular-nums">
                {summary?.txCount || 0} {t(lang, 'transactions')}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-md border border-brand-border bg-brand-tint p-3.5">
                <p className="text-xs font-semibold text-brand-primary-hover">
                  {t(lang, 'targetDrawer')}
                </p>
                <p className="mt-1 font-mono text-lg font-extrabold text-abyssal tabular-nums">
                  {formatRupiah(summary?.expectedCash || 0)}
                </p>
              </div>
              <div className="rounded-md border border-border-subtle bg-canvas p-3.5">
                <p className="text-xs text-ink-muted">QRIS</p>
                <p className="mt-1 font-mono text-base font-bold text-abyssal tabular-nums">
                  {formatRupiah(summary?.qrisTotal || 0)}
                </p>
              </div>
              <div className="rounded-md border border-border-subtle bg-canvas p-3.5">
                <p className="text-xs text-ink-muted">Transfer</p>
                <p className="mt-1 font-mono text-base font-bold text-abyssal tabular-nums">
                  {formatRupiah(summary?.transferTotal || 0)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="rounded border border-border-subtle p-3">
                <p className="text-ink-muted">Total Omzet Shift</p>
                <p className="mt-1 font-mono font-bold text-abyssal tabular-nums">
                  {formatRupiah(summary?.totalRevenue || 0)}
                </p>
              </div>
              <div className="rounded border border-border-subtle p-3">
                <p className="text-ink-muted">{t(lang, 'dailyTicket')}</p>
                <p className="mt-1 font-mono font-bold text-abyssal tabular-nums">
                  {formatRupiah(summary?.byCategory?.tiketHarian?.total || 0)}
                </p>
              </div>
              <div className="rounded border border-border-subtle p-3">
                <p className="text-ink-muted">{t(lang, 'membership')}</p>
                <p className="mt-1 font-mono font-bold text-abyssal tabular-nums">
                  {formatRupiah(summary?.byCategory?.membership?.total || 0)}
                </p>
              </div>
              <div className="rounded border border-border-subtle p-3">
                <p className="text-ink-muted">{t(lang, 'shop')}</p>
                <p className="mt-1 font-mono font-bold text-abyssal tabular-nums">
                  {formatRupiah(summary?.byCategory?.belanja?.total || 0)}
                </p>
              </div>
            </div>
          </section>

          {/* Close Shift Panel (Always Available, Warning if < 17:30) */}
          <section className="xl:col-span-5 rounded-lg border border-border-subtle bg-surface p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-abyssal">{t(lang, 'closeCashier')}</h2>
              <span className="font-mono text-xs text-ink-muted tabular-nums">
                Sekarang: {formatTime(nowTick.toISOString())}
              </span>
            </div>

            {isEarlyClose ? (
              <div
                role="alert"
                className="rounded-md border border-amber-300 bg-[#FEF3C7] px-3.5 py-3 space-y-1"
              >
                <p className="text-xs font-bold text-[#92400E]">
                  {t(lang, 'earlyCloseWarningTitle')}
                </p>
                <p className="text-xs text-[#92400E]">{t(lang, 'earlyCloseWarningDesc')}</p>
              </div>
            ) : null}

            <div className="space-y-4">
              <div>
                <label
                  htmlFor={`${formId}-actual`}
                  className="block text-xs font-semibold text-abyssal mb-1"
                >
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
                <label
                  htmlFor={`${formId}-close-notes`}
                  className="block text-xs font-semibold text-abyssal mb-1"
                >
                  {t(lang, 'handoverNotes')}
                </label>
                <textarea
                  id={`${formId}-close-notes`}
                  rows={3}
                  value={closingNotes}
                  onChange={(e) => setClosingNotes(e.target.value)}
                  placeholder="Catatan uang laci atau serah terima (opsional)"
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
                  <th className="py-3 px-4">Ditutup Oleh</th>
                  <th className="py-3 px-4">Periode Perhitungan</th>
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
                    <td className="py-3 px-4 font-mono text-ink-muted whitespace-nowrap">
                      {formatDateTime(s.openedAt)}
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
            className="relative z-10 w-full max-w-md rounded-lg border border-border-subtle bg-surface p-5 shadow-xl space-y-4"
          >
            <h3 id="confirm-close-shift-title" className="text-base font-bold text-abyssal">
              {t(lang, 'confirmCloseTitle')}
            </h3>

            {isEarlyClose ? (
              <div className="rounded-md border border-amber-300 bg-[#FEF3C7] px-3.5 py-2.5 text-xs text-[#92400E] space-y-1">
                <p className="font-bold">
                  Peringatan: Belum saatnya tutup shift (sekarang pukul{' '}
                  {formatTime(nowTick.toISOString())}, minimal tutup normal 17:30).
                </p>
                <p>Anda tetap diperbolehkan melanjutkan penutupan jika diperlukan.</p>
              </div>
            ) : null}

            <p className="text-sm text-ink-muted">
              Tutup shift atas nama <strong className="text-abyssal">{profile?.fullName}</strong>{' '}
              dengan uang tunai fisik aktual{' '}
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
                className={`min-h-[40px] rounded-md px-4 text-xs font-semibold text-white disabled:opacity-60 ${
                  isEarlyClose
                    ? 'bg-signal-amber hover:opacity-90'
                    : 'bg-brand-primary hover:bg-brand-primary-hover'
                }`}
              >
                {closingBusy
                  ? t(lang, 'saving')
                  : isEarlyClose
                    ? t(lang, 'earlyCloseConfirmBtn')
                    : t(lang, 'confirmCloseBtn')}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
