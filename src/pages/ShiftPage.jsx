import { useState } from 'react'
import { AlertCircle, CheckCircle2, Clock, Lock, PlayCircle, X } from 'lucide-react'
import { SHIFT_SCHEDULES } from '../repositories/seedData'
import { formatDateTime, formatRupiah, formatTime } from '../utils/formatters'
import { t, translateCategory } from '../utils/i18n'

export default function ShiftPage({
  lang = 'id',
  demoRole,
  activeShift,
  shiftSummary,
  closedShifts,
  onOpenShift,
  onCloseShift,
}) {
  const [cashierName, setCashierName] = useState('Rina Kusuma')
  const [selectedSchedule, setSelectedSchedule] = useState(SHIFT_SCHEDULES[0].id)
  const [customTimeRange, setCustomTimeRange] = useState('08:00 - 17:00')
  const [openingCash, setOpeningCash] = useState('500000')
  const [actualCash, setActualCash] = useState(
    shiftSummary ? String(shiftSummary.expectedCash) : ''
  )
  const [notes, setNotes] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [feedback, setFeedback] = useState(null)

  const expectedCash = shiftSummary?.expectedCash ?? 0
  const parsedActual = Number(actualCash) || 0
  const liveVariance = parsedActual - expectedCash

  const handleScheduleChange = (id) => {
    setSelectedSchedule(id)
    const found = SHIFT_SCHEDULES.find((s) => s.id === id)
    if (found) setCustomTimeRange(found.timeRange)
  }

  const handleOpenSubmit = (e) => {
    e.preventDefault()
    try {
      const found = SHIFT_SCHEDULES.find((s) => s.id === selectedSchedule)
      const opened = onOpenShift({
        cashierName,
        shiftLabel: found?.label || 'Shift',
        timeRange: customTimeRange.trim() || found?.timeRange || '08:00 - 17:00',
        openingCash: Number(openingCash) || 0,
      })
      setActualCash(String(opened.openingCash))
      setFeedback({
        type: 'success',
        text: `${opened.shiftLabel} (${opened.timeRange}) atas nama ${opened.cashierName} dibuka.`,
      })
    } catch (err) {
      setFeedback({ type: 'error', text: err.message })
    }
  }

  const handleRequestClose = (e) => {
    e.preventDefault()
    setConfirmOpen(true)
  }

  const handleConfirmClose = () => {
    try {
      onCloseShift({ actualCash: parsedActual, notes })
      setConfirmOpen(false)
      setNotes('')
      setFeedback({
        type: 'success',
        text: 'Laporan closing shift berhasil disimpan.',
      })
    } catch (err) {
      setConfirmOpen(false)
      setFeedback({ type: 'error', text: err.message })
    }
  }

  const renderVarianceLabel = (variance) => {
    if (variance === 0) {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-md border border-[#E4E4E7] bg-white px-2.5 py-1 text-xs font-semibold text-[#121512]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#15803D]" aria-hidden="true" />
          {t(lang, 'exactMatch')} ({formatRupiah(0)})
        </span>
      )
    }
    if (variance > 0) {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-md border border-[#F3D9C4] bg-[#FFF7ED] px-2.5 py-1 text-xs font-semibold text-[#A84805] tabular-nums">
          <span className="h-1.5 w-1.5 rounded-full bg-[#D06512]" aria-hidden="true" />
          {t(lang, 'over')} +{formatRupiah(variance)}
        </span>
      )
    }
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50/70 px-2.5 py-1 text-xs font-semibold text-red-800 tabular-nums">
        <span className="h-1.5 w-1.5 rounded-full bg-[#B91C1C]" aria-hidden="true" />
        {t(lang, 'short')} {formatRupiah(variance)}
      </span>
    )
  }

  const cat = shiftSummary?.byCategory

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          role="status"
          className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium ${
            feedback.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-800'
              : 'border-[#E4E4E7] bg-white text-[#121512]'
          }`}
        >
          {feedback.type === 'error' ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-[#B91C1C]" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#15803D]" aria-hidden="true" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {!activeShift ? (
        <section className="max-w-xl rounded-xl border border-[#E4E4E7] bg-white p-6">
          <div className="flex items-center gap-2.5">
            <PlayCircle className="h-5 w-5 text-[#A84805]" aria-hidden="true" />
            <h2 className="text-base font-semibold text-[#121512]">Buka Shift Kasir</h2>
          </div>

          <form onSubmit={handleOpenSubmit} className="mt-5 space-y-4">
            <div>
              <label htmlFor="open-cashier-name" className="mb-1 block text-xs font-medium text-[#52525B]">
                Nama Kasir
              </label>
              <input
                id="open-cashier-name"
                type="text"
                required
                value={cashierName}
                onChange={(e) => setCashierName(e.target.value)}
                className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] px-3 text-sm text-[#121512]"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="open-shift-schedule" className="mb-1 block text-xs font-medium text-[#52525B]">
                  Jadwal Shift
                </label>
                <select
                  id="open-shift-schedule"
                  value={selectedSchedule}
                  onChange={(e) => handleScheduleChange(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] bg-white px-3 text-sm text-[#121512]"
                >
                  {SHIFT_SCHEDULES.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label} ({s.timeRange})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="open-time-range" className="mb-1 block text-xs font-medium text-[#52525B]">
                  Rentang Waktu
                </label>
                <input
                  id="open-time-range"
                  type="text"
                  required
                  value={customTimeRange}
                  onChange={(e) => setCustomTimeRange(e.target.value)}
                  placeholder="08:00 - 17:00"
                  className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] px-3 text-sm text-[#121512] tabular-nums"
                />
              </div>
            </div>

            <div>
              <label htmlFor="open-cash-amount" className="mb-1 block text-xs font-medium text-[#52525B]">
                Modal Awal Laci (Rp)
              </label>
              <input
                id="open-cash-amount"
                type="number"
                min={0}
                step={1}
                required
                value={openingCash}
                onChange={(e) => setOpeningCash(e.target.value)}
                className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] px-3 text-sm text-[#121512] tabular-nums"
              />
            </div>

            <button
              type="submit"
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#A84805] px-4 text-sm font-semibold text-white hover:bg-[#8C3B03]"
            >
              <PlayCircle className="h-4 w-4" aria-hidden="true" />
              Buka Shift
            </button>
          </form>
        </section>
      ) : (
        <div className="space-y-6">
          {/* Header Info Shift Aktif */}
          <section className="rounded-xl border border-[#E4E4E7] bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Clock className="h-5 w-5 text-[#A84805]" aria-hidden="true" />
                <div>
                  <h2 className="text-base font-semibold text-[#121512]">
                    {activeShift.shiftLabel} ({activeShift.timeRange})
                  </h2>
                  <p className="text-xs text-[#52525B] tabular-nums">
                    Kasir: {activeShift.cashierName} | Buka {formatDateTime(activeShift.openedAt)}
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-md border border-[#E4E4E7] bg-[#FBFBFA] px-3 py-1 text-xs font-semibold text-[#121512]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#15803D]" aria-hidden="true" />
                {t(lang, 'activeShiftBadge')}
              </span>
            </div>
            <p className="mt-2 text-xs text-[#52525B]">{t(lang, 'autoShiftNote')}</p>

            {/* Detail Rincian 3 Kategori: Tiket Harian, Membership, Belanja */}
            <div className="mt-5 grid gap-4 md:grid-cols-3">
              {/* Tiket Harian */}
              <div className="rounded-xl border border-[#E4E4E7] bg-[#FBFBFA] p-4">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-sm font-bold text-[#121512]">{t(lang, 'dailyTicket')}</h3>
                  <span className="text-xs font-semibold text-[#52525B] tabular-nums">
                    {cat?.tiketHarian.qty || 0} {t(lang, 'people')}
                  </span>
                </div>
                <p className="mt-1 text-lg font-bold text-[#A84805] tabular-nums">
                  {formatRupiah(cat?.tiketHarian.total || 0)}
                </p>
                <dl className="mt-3 space-y-1.5 border-t border-[#E4E4E7] pt-2.5 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-[#52525B]">{t(lang, 'cash')}</dt>
                    <dd className="font-semibold tabular-nums text-[#121512]">
                      {formatRupiah(cat?.tiketHarian.tunai || 0)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#52525B]">QRIS</dt>
                    <dd className="font-semibold tabular-nums text-[#121512]">
                      {formatRupiah(cat?.tiketHarian.qris || 0)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#52525B]">Transfer</dt>
                    <dd className="font-semibold tabular-nums text-[#121512]">
                      {formatRupiah(cat?.tiketHarian.transfer || 0)}
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Membership */}
              <div className="rounded-xl border border-[#E4E4E7] bg-[#FBFBFA] p-4">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-sm font-bold text-[#121512]">{t(lang, 'membership')}</h3>
                  <span className="text-xs font-semibold text-[#52525B] tabular-nums">
                    {cat?.membership.txCount || 0} {t(lang, 'transactions')}
                  </span>
                </div>
                <p className="mt-1 text-lg font-bold text-[#A84805] tabular-nums">
                  {formatRupiah(cat?.membership.total || 0)}
                </p>
                <dl className="mt-3 space-y-1.5 border-t border-[#E4E4E7] pt-2.5 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-[#52525B]">{t(lang, 'cash')}</dt>
                    <dd className="font-semibold tabular-nums text-[#121512]">
                      {formatRupiah(cat?.membership.tunai || 0)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#52525B]">QRIS</dt>
                    <dd className="font-semibold tabular-nums text-[#121512]">
                      {formatRupiah(cat?.membership.qris || 0)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#52525B]">Transfer</dt>
                    <dd className="font-semibold tabular-nums text-[#121512]">
                      {formatRupiah(cat?.membership.transfer || 0)}
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Belanja */}
              <div className="rounded-xl border border-[#E4E4E7] bg-[#FBFBFA] p-4">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-sm font-bold text-[#121512]">{t(lang, 'shop')}</h3>
                  <span className="text-xs font-semibold text-[#52525B] tabular-nums">
                    {cat?.belanja.qty || 0} item
                  </span>
                </div>
                <p className="mt-1 text-lg font-bold text-[#A84805] tabular-nums">
                  {formatRupiah(cat?.belanja.total || 0)}
                </p>
                <dl className="mt-3 space-y-1.5 border-t border-[#E4E4E7] pt-2.5 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-[#52525B]">{t(lang, 'cash')}</dt>
                    <dd className="font-semibold tabular-nums text-[#121512]">
                      {formatRupiah(cat?.belanja.tunai || 0)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#52525B]">QRIS</dt>
                    <dd className="font-semibold tabular-nums text-[#121512]">
                      {formatRupiah(cat?.belanja.qris || 0)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#52525B]">Transfer</dt>
                    <dd className="font-semibold tabular-nums text-[#121512]">
                      {formatRupiah(cat?.belanja.transfer || 0)}
                    </dd>
                  </div>
                </dl>
              </div>
            </div>

            {/* Detail Item Transaksi Shift Ini */}
            {(shiftSummary?.txCount || 0) > 0 && (
              <div className="mt-5 overflow-x-auto rounded-lg border border-[#E4E4E7]">
                <table className="w-full min-w-[540px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E4E4E7] bg-[#FBFBFA] font-semibold text-[#52525B]">
                      <th className="px-3.5 py-2.5">Jam</th>
                      <th className="px-3.5 py-2.5">Kategori</th>
                      <th className="px-3.5 py-2.5">Pelanggan</th>
                      <th className="px-3.5 py-2.5">Rincian</th>
                      <th className="px-3.5 py-2.5">Metode</th>
                      <th className="px-3.5 py-2.5 text-right">Nominal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E4E7]">
                    {[
                      ...(cat?.tiketHarian.details || []),
                      ...(cat?.membership.details || []),
                      ...(cat?.belanja.details || []),
                    ]
                      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
                      .map((tx) => (
                        <tr key={tx.id}>
                          <td className="px-3.5 py-2.5 text-[#52525B] tabular-nums">
                            {formatTime(tx.createdAt)}
                          </td>
                          <td className="px-3.5 py-2.5 font-medium text-[#121512]">
                            {translateCategory(lang, tx.category)}
                          </td>
                          <td className="px-3.5 py-2.5 text-[#121512]">{tx.customerName}</td>
                          <td className="px-3.5 py-2.5 text-[#52525B]">
                            {tx.items.map((i) => `${i.name} (${i.qty}x)`).join(', ')}
                          </td>
                          <td className="px-3.5 py-2.5 font-medium text-[#121512]">
                            {tx.paymentMethod}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-semibold tabular-nums text-[#121512]">
                            {formatRupiah(tx.totalAmount)}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Rekap Laci & Tutup Kasir */}
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="rounded-xl border border-[#E4E4E7] bg-white p-5 lg:col-span-5">
              <h2 className="text-base font-semibold text-[#121512]">{t(lang, 'drawerRecap')}</h2>
              <dl className="mt-4 space-y-2.5 text-sm">
                <div className="flex justify-between border-b border-[#E4E4E7] pb-2">
                  <dt className="text-[#52525B]">{t(lang, 'initialDrawer')}</dt>
                  <dd className="font-semibold tabular-nums text-[#121512]">
                    {formatRupiah(activeShift.openingCash)}
                  </dd>
                </div>
                <div className="flex justify-between border-b border-[#E4E4E7] pb-2">
                  <dt className="text-[#52525B]">{t(lang, 'cashIn')}</dt>
                  <dd className="font-semibold tabular-nums text-[#121512]">
                    {formatRupiah(shiftSummary?.cashTotal || 0)}
                  </dd>
                </div>
                <div className="flex justify-between border-b border-[#E4E4E7] pb-2">
                  <dt className="text-[#52525B]">Total QRIS</dt>
                  <dd className="font-semibold tabular-nums text-[#121512]">
                    {formatRupiah(shiftSummary?.qrisTotal || 0)}
                  </dd>
                </div>
                <div className="flex justify-between border-b border-[#E4E4E7] pb-2">
                  <dt className="text-[#52525B]">Total Transfer</dt>
                  <dd className="font-semibold tabular-nums text-[#121512]">
                    {formatRupiah(shiftSummary?.transferTotal || 0)}
                  </dd>
                </div>
                <div className="flex justify-between pt-1">
                  <dt className="font-semibold text-[#121512]">{t(lang, 'targetDrawer')}</dt>
                  <dd className="text-base font-bold tabular-nums text-[#A84805]">
                    {formatRupiah(expectedCash)}
                  </dd>
                </div>
              </dl>
            </section>

            <section className="rounded-xl border border-[#E4E4E7] bg-white p-5 lg:col-span-7">
              <h2 className="text-base font-semibold text-[#121512]">{t(lang, 'closeCashier')}</h2>

              <form onSubmit={handleRequestClose} className="mt-4 space-y-4">
                <div>
                  <label htmlFor="actual-cash" className="mb-1 block text-xs font-medium text-[#52525B]">
                    {t(lang, 'actualCash')}
                  </label>
                  <input
                    id="actual-cash"
                    type="number"
                    min={0}
                    step={1}
                    required
                    value={actualCash}
                    onChange={(e) => setActualCash(e.target.value)}
                    className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] px-3 text-base font-bold text-[#121512] tabular-nums"
                  />
                </div>

                <div className="flex items-center justify-between rounded-lg bg-[#F4F4F5] px-4 py-3">
                  <span className="text-xs font-semibold text-[#52525B]">{t(lang, 'variance')}</span>
                  {renderVarianceLabel(liveVariance)}
                </div>

                <div>
                  <label htmlFor="shift-notes" className="mb-1 block text-xs font-medium text-[#52525B]">
                    {t(lang, 'handoverNotes')}
                  </label>
                  <textarea
                    id="shift-notes"
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full rounded-lg border border-[#E4E4E7] p-3 text-sm text-[#121512] placeholder:text-[#71717A]"
                  />
                </div>

                <button
                  type="submit"
                  className="inline-flex min-h-[44px] w-full items-center justify-center rounded-lg bg-[#121512] px-4 text-sm font-semibold text-white hover:bg-zinc-800"
                >
                  {t(lang, 'saveClosingReport')}
                </button>
              </form>
            </section>
          </div>
        </div>
      )}

      {/* Riwayat Laporan Closing Shift */}
      <section className="rounded-xl border border-[#E4E4E7] bg-white p-5">
        <h2 className="text-base font-semibold text-[#121512]">
          {t(lang, 'closingHistory')}
        </h2>

        {demoRole !== 'owner' ? (
          <div className="mt-4 flex items-center gap-3 rounded-lg border border-[#E4E4E7] bg-[#FBFBFA] p-4 text-sm text-[#52525B]">
            <Lock className="h-4 w-4 shrink-0 text-[#A84805]" aria-hidden="true" />
            <span>{t(lang, 'ownerOnlyArchive')}</span>
          </div>
        ) : closedShifts.length === 0 ? (
          <div className="mt-4 rounded-lg border border-dashed border-[#E4E4E7] bg-[#FBFBFA] p-6 text-center text-sm text-[#52525B]">
            {t(lang, 'noClosedShifts')}
          </div>
        ) : (
          <>
            <div className="mt-4 divide-y divide-[#E4E4E7] rounded-lg border border-[#E4E4E7] md:hidden">
              {closedShifts.map((s) => (
                <div key={s.id} className="space-y-2 p-3.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-[#121512]">{s.cashierName}</p>
                      <p className="text-[#52525B] tabular-nums">
                        {s.shiftLabel || 'Shift'} ({s.timeRange || '-'})
                      </p>
                    </div>
                    {renderVarianceLabel(s.variance)}
                  </div>
                  <div className="flex justify-between text-[#52525B] tabular-nums">
                    <span>Target: {formatRupiah(s.expectedCash)}</span>
                    <span className="font-semibold text-[#121512]">
                      Aktual: {formatRupiah(s.actualCash)}
                    </span>
                  </div>
                  <p className="text-[#52525B] tabular-nums">
                    Tutup: {formatDateTime(s.closedAt)}
                  </p>
                  {s.notes && <p className="text-[#52525B]">{s.notes}</p>}
                </div>
              ))}
            </div>

            <div className="mt-4 hidden overflow-x-auto md:block">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E4E4E7] text-xs font-semibold text-[#52525B]">
                    <th className="py-2.5 pr-4">Shift</th>
                    <th className="py-2.5 pr-4">Kasir</th>
                    <th className="py-2.5 pr-4">Waktu Tutup</th>
                    <th className="py-2.5 pr-4">Target Tunai</th>
                    <th className="py-2.5 pr-4">Tunai Aktual</th>
                    <th className="py-2.5 pr-4">Selisih</th>
                    <th className="py-2.5">Catatan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7]">
                  {closedShifts.map((s) => (
                    <tr key={s.id}>
                      <td className="py-3 pr-4 text-xs">
                        <p className="font-semibold text-[#121512]">{s.shiftLabel || 'Shift'}</p>
                        <p className="text-[#52525B] tabular-nums">{s.timeRange || '-'}</p>
                      </td>
                      <td className="py-3 pr-4 font-semibold text-[#121512]">{s.cashierName}</td>
                      <td className="py-3 pr-4 text-xs text-[#52525B] tabular-nums">
                        {formatDateTime(s.closedAt)}
                      </td>
                      <td className="py-3 pr-4 tabular-nums">{formatRupiah(s.expectedCash)}</td>
                      <td className="py-3 pr-4 font-semibold tabular-nums">
                        {formatRupiah(s.actualCash)}
                      </td>
                      <td className="py-3 pr-4">{renderVarianceLabel(s.variance)}</td>
                      <td className="py-3 text-xs text-[#52525B]">{s.notes || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Modal Konfirmasi Simpan Laporan Closing Shift */}
      {confirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-close-title"
          onClick={() => setConfirmOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-[#E4E4E7] bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 id="confirm-close-title" className="text-base font-bold text-[#121512]">
                {t(lang, 'confirmCloseTitle')}
              </h2>
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                aria-label={t(lang, 'close')}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#52525B] hover:bg-[#F4F4F5]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <dl className="mt-4 space-y-2 rounded-lg border border-[#E4E4E7] bg-[#FBFBFA] p-4 text-sm">
              <div className="flex justify-between">
                <dt className="text-[#52525B]">Shift</dt>
                <dd className="font-semibold text-[#121512]">
                  {activeShift?.shiftLabel} ({activeShift?.timeRange})
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#52525B]">{t(lang, 'targetDrawer')}</dt>
                <dd className="font-semibold tabular-nums">{formatRupiah(expectedCash)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#52525B]">{t(lang, 'actualCash')}</dt>
                <dd className="font-bold tabular-nums text-[#121512]">
                  {formatRupiah(parsedActual)}
                </dd>
              </div>
              <div className="flex items-center justify-between pt-1">
                <dt className="text-[#52525B]">{t(lang, 'variance')}</dt>
                <dd>{renderVarianceLabel(liveVariance)}</dd>
              </div>
            </dl>

            <div className="mt-5 flex gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-lg border border-[#E4E4E7] bg-white px-4 text-sm font-semibold text-[#121512] hover:bg-[#F4F4F5]"
              >
                {t(lang, 'checkAgain')}
              </button>
              <button
                type="button"
                onClick={handleConfirmClose}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-lg bg-[#A84805] px-4 text-sm font-semibold text-white hover:bg-[#8C3B03]"
              >
                {t(lang, 'confirmCloseBtn')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
