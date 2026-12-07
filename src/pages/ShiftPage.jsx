import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { shiftRepo } from '../repositories/shiftRepo'
import { formatDate, formatRupiah } from '../utils/formatters'
import { t } from '../utils/i18n'
import { useTodayKey } from '../utils/useTodayKey'

export function ShiftPage({
  lang = 'id',
  profile,
  closedShifts = [],
  transactions = [],
  cashierExpenses = [],
  onRefresh,
}) {
  const formId = useId()
  const todayKey = useTodayKey()
  const prevTodayRef = useRef(todayKey)
  const [form, setForm] = useState(() => ({
    date: todayKey,
    startTime: '07:00',
    endTime: '18:00',
    openingCash: '',
    actualCash: '',
    notes: '',
  }))

  useEffect(() => {
    const prevToday = prevTodayRef.current
    if (prevToday === todayKey) return
    prevTodayRef.current = todayKey
    setForm((prev) => (prev.date === prevToday ? { ...prev, date: todayKey } : prev))
  }, [todayKey])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const isOwner = profile?.role === 'owner'

  useEffect(() => {
    if (!deleteTarget) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape' && !deleting) setDeleteTarget(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [deleteTarget, deleting])

  const handleDeleteShift = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    setError('')
    setSuccess('')
    try {
      await shiftRepo.deleteShift(deleteTarget.id)
      setDeleteTarget(null)
      setSuccess('Catatan shift dipindahkan ke Tong Sampah.')
      await onRefresh()
    } catch (err) {
      setError(err.message || 'Gagal menghapus catatan shift.')
    } finally {
      setDeleting(false)
    }
  }

  const setField = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }))
    setError('')
    setSuccess('')
  }

  const preview = useMemo(() => {
    if (!form.date || !form.startTime || !form.endTime) return null
    const start = new Date(`${form.date}T${form.startTime}:00+07:00`)
    const end = new Date(`${form.date}T${form.endTime}:00+07:00`)
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) return null
    if (start >= end) return null
    return shiftRepo.computeShiftSummary(
      {
        id: 'preview',
        openedAt: start.toISOString(),
        closedAt: end.toISOString(),
        openingCash: Math.max(0, Number(form.openingCash) || 0),
      },
      transactions,
      cashierExpenses
    )
  }, [form.date, form.startTime, form.endTime, form.openingCash, transactions, cashierExpenses])

  const actualCash = Number(form.actualCash) || 0
  const variance = preview && form.actualCash !== '' ? actualCash - preview.expectedCash : null

  const handleSubmit = async (event) => {
    event.preventDefault()
    setSaving(true)
    setError('')
    setSuccess('')
    try {
      await shiftRepo.recordShift({
        date: form.date,
        startTime: form.startTime,
        endTime: form.endTime,
        openingCash: form.openingCash,
        actualCash: form.actualCash,
        notes: form.notes,
      })
      setSuccess('Catatan shift tersimpan.')
      setForm((prev) => ({ ...prev, openingCash: '', actualCash: '', notes: '' }))
      await onRefresh()
    } catch (err) {
      setError(err.message || 'Gagal menyimpan catatan shift.')
    } finally {
      setSaving(false)
    }
  }

  const inputClass =
    'w-full min-h-[44px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal'

  return (
    <div className="space-y-6">
      {error ? (
        <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-signal-danger">
          {error}
        </div>
      ) : null}

      {success ? (
        <div role="status" className="rounded-md border border-emerald-200 bg-[#F0FDF4] px-4 py-3 text-xs font-semibold text-signal-success">
          {success}
        </div>
      ) : null}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <form onSubmit={handleSubmit} className="xl:col-span-5 rounded-lg border border-border-subtle bg-surface p-5 space-y-4">
          <div>
            <h2 className="text-lg font-bold text-abyssal">Catat shift</h2>
            <p className="mt-1 text-xs text-ink-muted">
              Pilih tanggal dan jam, lalu isi tunai awal dan tunai saat ini. Transaksi pada rentang itu dihitung otomatis.
            </p>
          </div>

          <div>
            <label htmlFor={`${formId}-date`} className="block text-xs font-semibold text-abyssal mb-1">Tanggal</label>
            <input id={`${formId}-date`} type="date" required value={form.date}
              onChange={(e) => setField('date', e.target.value)} className={inputClass} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${formId}-start`} className="block text-xs font-semibold text-abyssal mb-1">Jam mulai</label>
              <input id={`${formId}-start`} type="time" required value={form.startTime}
                onChange={(e) => setField('startTime', e.target.value)} className={inputClass} />
            </div>
            <div>
              <label htmlFor={`${formId}-end`} className="block text-xs font-semibold text-abyssal mb-1">Jam selesai</label>
              <input id={`${formId}-end`} type="time" required value={form.endTime}
                onChange={(e) => setField('endTime', e.target.value)} className={inputClass} />
            </div>
          </div>

          <div>
            <label htmlFor={`${formId}-opening`} className="block text-xs font-semibold text-abyssal mb-1">Tunai awal (Rp)</label>
            <input id={`${formId}-opening`} type="number" min="0" max="2147483647" step="1" required
              value={form.openingCash} onChange={(e) => setField('openingCash', e.target.value)}
              className={`${inputClass} font-mono`} />
          </div>

          <div>
            <label htmlFor={`${formId}-actual`} className="block text-xs font-semibold text-abyssal mb-1">Tunai saat ini (Rp)</label>
            <input id={`${formId}-actual`} type="number" min="0" max="2147483647" step="1" required
              value={form.actualCash} onChange={(e) => setField('actualCash', e.target.value)}
              className={`${inputClass} font-mono`} />
          </div>

          <div>
            <label htmlFor={`${formId}-notes`} className="block text-xs font-semibold text-abyssal mb-1">Catatan (opsional)</label>
            <textarea id={`${formId}-notes`} rows={2} value={form.notes}
              onChange={(e) => setField('notes', e.target.value)}
              className="w-full rounded-md border border-border-subtle bg-surface p-3 text-sm text-abyssal" />
          </div>

          <button disabled={saving}
            className="w-full min-h-[44px] rounded-md bg-brand-primary px-4 text-sm font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60">
            {saving ? t(lang, 'saving') : 'Simpan catatan shift'}
          </button>
        </form>

        <section className="xl:col-span-7 rounded-lg border border-border-subtle bg-surface p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3">
            <h2 className="text-base font-bold text-abyssal">Rekap rentang jam</h2>
            <span className="font-mono text-xs text-ink-muted">
              {preview?.txCount || 0} {t(lang, 'transactions')}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-md border border-brand-border bg-brand-tint p-3.5">
              <p className="text-xs font-semibold text-brand-primary-hover">Tunai seharusnya</p>
              <p className="mt-1 font-mono text-lg font-extrabold text-abyssal tabular-nums">
                {formatRupiah(preview?.expectedCash || 0)}
              </p>
            </div>
            <div className="rounded-md border border-border-subtle bg-canvas p-3.5">
              <p className="text-xs text-ink-muted">QRIS</p>
              <p className="mt-1 font-mono text-base font-bold text-abyssal tabular-nums">
                {formatRupiah(preview?.qrisTotal || 0)}
              </p>
            </div>
            <div className="rounded-md border border-border-subtle bg-canvas p-3.5">
              <p className="text-xs text-ink-muted">Transfer</p>
              <p className="mt-1 font-mono text-base font-bold text-abyssal tabular-nums">
                {formatRupiah(preview?.transferTotal || 0)}
              </p>
            </div>
            <div className="rounded-md border border-border-subtle bg-canvas p-3.5">
              <p className="text-xs text-ink-muted">Pengeluaran tunai</p>
              <p className="mt-1 font-mono text-base font-bold text-signal-danger tabular-nums">
                -{formatRupiah(preview?.cashExpenseTotal || 0)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="rounded border border-border-subtle p-3">
              <p className="text-ink-muted">Total omzet</p>
              <p className="mt-1 font-mono font-bold text-abyssal tabular-nums">{formatRupiah(preview?.totalRevenue || 0)}</p>
            </div>
            <div className="rounded border border-border-subtle p-3">
              <p className="text-ink-muted">{t(lang, 'dailyTicket')}</p>
              <p className="mt-1 font-mono font-bold text-abyssal tabular-nums">{formatRupiah(preview?.byCategory?.tiketHarian?.total || 0)}</p>
            </div>
            <div className="rounded border border-border-subtle p-3">
              <p className="text-ink-muted">{t(lang, 'membership')}</p>
              <p className="mt-1 font-mono font-bold text-abyssal tabular-nums">{formatRupiah(preview?.byCategory?.membership?.total || 0)}</p>
            </div>
            <div className="rounded border border-border-subtle p-3">
              <p className="text-ink-muted">{t(lang, 'shop')}</p>
              <p className="mt-1 font-mono font-bold text-abyssal tabular-nums">{formatRupiah(preview?.byCategory?.belanja?.total || 0)}</p>
            </div>
          </div>

          <div className="flex items-center justify-between rounded-md border border-border-subtle bg-canvas px-3.5 py-2.5 text-xs">
            <span className="font-semibold text-ink-muted">{t(lang, 'variance')}</span>
            <span className={`font-mono font-bold tabular-nums ${
              variance === null || variance === 0
                ? 'text-signal-success'
                : variance > 0 ? 'text-[#92400E]' : 'text-signal-danger'
            }`}>
              {variance === null
                ? '-'
                : variance === 0
                  ? t(lang, 'exactMatch')
                  : variance > 0
                    ? `+${formatRupiah(variance)} (${t(lang, 'over')})`
                    : `${formatRupiah(variance)} (${t(lang, 'short')})`}
            </span>
          </div>
        </section>
      </div>

      <section className="rounded-lg border border-border-subtle bg-surface overflow-hidden">
        <div className="border-b border-border-subtle px-5 py-4">
          <h2 className="text-base font-bold text-abyssal">Riwayat catatan shift</h2>
        </div>

        {closedShifts.length === 0 ? (
          <p className="p-6 text-sm text-ink-muted">Belum ada catatan shift.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-border-subtle bg-canvas text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  <th className="py-3 px-4">Tanggal</th>
                  <th className="py-3 px-4">Jam</th>
                  <th className="py-3 px-4">Dicatat Oleh</th>
                  <th className="py-3 px-4 text-right">Tunai Awal</th>
                  <th className="py-3 px-4 text-right">Tunai Saat Ini</th>
                  <th className="py-3 px-4 text-right">{t(lang, 'targetDrawer')}</th>
                  <th className="py-3 px-4 text-right">{t(lang, 'variance')}</th>
                  <th className="py-3 px-4">{t(lang, 'notes')}</th>
                  {isOwner ? <th className="py-3 px-4 text-right">Aksi</th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle text-xs">
                {closedShifts.map((s) => (
                  <tr key={s.id} className="hover:bg-canvas/60">
                    <td className="py-3 px-4 font-mono text-ink-muted whitespace-nowrap">{formatDate(s.openedAt)}</td>
                    <td className="py-3 px-4 font-mono text-ink-muted whitespace-nowrap">{s.timeRange || '-'}</td>
                    <td className="py-3 px-4 font-bold text-abyssal">{s.cashierName}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatRupiah(s.openingCash)}</td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-abyssal tabular-nums">
                      {s.actualCash === null ? '-' : formatRupiah(s.actualCash)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatRupiah(s.expectedCash)}</td>
                    <td className={`py-3 px-4 text-right font-mono font-bold tabular-nums ${
                      (s.variance || 0) === 0 ? 'text-signal-success' : (s.variance || 0) > 0 ? 'text-[#92400E]' : 'text-signal-danger'
                    }`}>
                      {formatRupiah(s.variance || 0)}
                    </td>
                    <td className="py-3 px-4 text-ink-muted">{s.notes || '-'}</td>
                    {isOwner ? (
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(s)}
                          className="min-h-[32px] rounded border border-red-200 bg-surface px-2.5 text-xs font-semibold text-signal-danger hover:bg-red-50"
                        >
                          Hapus
                        </button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {deleteTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label={t(lang, 'cancel')}
            onClick={deleting ? undefined : () => setDeleteTarget(null)}
            className="fixed inset-0 bg-abyssal/50 cursor-default"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-shift-title"
            className="relative z-10 w-full max-w-md rounded-lg border border-border-subtle bg-surface p-5 shadow-xl space-y-4"
          >
            <h3 id="delete-shift-title" className="text-base font-bold text-abyssal">
              Hapus catatan shift?
            </h3>
            <p className="text-sm text-ink-muted">
              Catatan shift {formatDate(deleteTarget.openedAt)} ({deleteTarget.timeRange}) akan dipindahkan ke Tong Sampah dan bisa dipulihkan Owner.
              Transaksi tidak ikut terhapus.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="min-h-[40px] rounded-md border border-border-subtle px-4 text-xs font-semibold text-abyssal"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleDeleteShift}
                className="min-h-[40px] rounded-md bg-signal-danger px-4 text-xs font-semibold text-white disabled:opacity-60"
              >
                {deleting ? t(lang, 'saving') : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
