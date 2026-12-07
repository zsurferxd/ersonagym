import { useMemo, useState } from 'react'
import { buildDailyBookkeeping } from '../utils/bookkeeping'
import { formatDate, formatRupiah } from '../utils/formatters'
import { t } from '../utils/i18n'

function formatDayHeading(dateKey) {
  const dt = new Date(`${dateKey}T12:00:00+07:00`)
  if (Number.isNaN(dt.getTime())) return dateKey
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(dt)
}

function formatTimeWib(iso) {
  if (!iso) return '-'
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) return '-'
  return new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Jakarta',
  }).format(dt)
}

export function DailyBookkeepingSection({
  lang = 'id',
  todayKey,
  startKey,
  endKey,
  transactions = [],
  members = [],
  visits = [],
  ledgerEntries = [],
  cashierExpenses = [],
  initialExpandedDate = null,
  onOpenSavedReceipt,
  onViewReceiptUrl,
}) {
  const [onlyActiveDays, setOnlyActiveDays] = useState(true)
  const [expandedDays, setExpandedDays] = useState(() =>
    initialExpandedDate ? { [initialExpandedDate]: true } : {}
  )

  const { days, totals } = useMemo(
    () =>
      buildDailyBookkeeping({
        startKey,
        endKey,
        transactions,
        members,
        visits,
        ledgerEntries,
        cashierExpenses,
      }),
    [startKey, endKey, transactions, members, visits, ledgerEntries, cashierExpenses]
  )

  const visibleDays = useMemo(
    () => (onlyActiveDays ? days.filter((d) => d.hasActivity) : days),
    [days, onlyActiveDays]
  )

  const toggleDay = (dateKey) => {
    setExpandedDays((prev) => ({ ...prev, [dateKey]: !prev[dateKey] }))
  }

  const allExpanded =
    visibleDays.length > 0 && visibleDays.every((d) => Boolean(expandedDays[d.dateKey]))

  const handleToggleAll = () => {
    if (allExpanded) {
      setExpandedDays({})
      return
    }
    const next = {}
    visibleDays.forEach((d) => {
      next[d.dateKey] = true
    })
    setExpandedDays(next)
  }

  return (
    <div className="space-y-5">
      {/* Range Bookkeeping Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-lg border border-border-subtle bg-surface p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            Total Pendapatan
          </p>
          <p className="mt-1.5 font-mono text-lg font-extrabold text-abyssal tabular-nums">
            {formatRupiah(totals.totalIncome)}
          </p>
          <p className="mt-1 text-xs text-ink-muted tabular-nums">
            {totals.transactionCount} transaksi · {totals.activeDays} hari aktif
          </p>
        </div>

        <div className="rounded-lg border border-border-subtle bg-surface p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            Total Pengeluaran
          </p>
          <p className="mt-1.5 font-mono text-lg font-extrabold text-signal-danger tabular-nums">
            {formatRupiah(totals.totalExpense)}
          </p>
          <p className="mt-1 text-xs text-ink-muted">Buku Kas + Pengeluaran Kasir</p>
        </div>

        <div className="rounded-lg border border-border-subtle bg-surface p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            Saldo Bersih
          </p>
          <p
            className={`mt-1.5 font-mono text-lg font-extrabold tabular-nums ${
              totals.netBalance < 0 ? 'text-signal-danger' : 'text-signal-success'
            }`}
          >
            {totals.netBalance < 0 ? '-' : ''}
            {formatRupiah(Math.abs(totals.netBalance))}
          </p>
          <p className="mt-1 font-mono text-xs text-ink-muted tabular-nums">
            {startKey} s/d {endKey}
          </p>
        </div>

        <div className="rounded-lg border border-border-subtle bg-surface p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            Member Baru &amp; Kunjungan
          </p>
          <p className="mt-1.5 font-mono text-lg font-extrabold text-abyssal tabular-nums">
            {totals.newMemberCount}{' '}
            <span className="font-sans text-xs font-medium text-ink-muted">member baru</span>
          </p>
          <p className="mt-1 text-xs text-ink-muted tabular-nums">
            {totals.renewCount} perpanjang · {totals.visitorPeopleCount} pengunjung harian
          </p>
        </div>
      </div>

      {/* Daily Bookkeeping Accordion List */}
      <section className="rounded-lg border border-border-subtle bg-surface overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-abyssal">
              Pembukuan Per Hari ({visibleDays.length} hari)
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Klik baris tanggal untuk membuka rincian belanja kasir, member baru, dan pengeluaran hari itu.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-abyssal cursor-pointer select-none">
              <input
                type="checkbox"
                checked={onlyActiveDays}
                onChange={(e) => setOnlyActiveDays(e.target.checked)}
                className="h-4 w-4 rounded border-border-subtle accent-brand-primary"
              />
              Hanya hari ada aktivitas
            </label>
            {visibleDays.length > 0 ? (
              <button
                type="button"
                onClick={handleToggleAll}
                className="min-h-[34px] rounded border border-border-subtle bg-canvas px-3 text-xs font-semibold text-abyssal hover:bg-surface-muted"
              >
                {allExpanded ? 'Tutup Semua' : 'Buka Semua'}
              </button>
            ) : null}
          </div>
        </div>

        {visibleDays.length === 0 ? (
          <p className="p-8 text-sm text-ink-muted text-center">
            Belum ada aktivitas pembukuan pada rentang tanggal ini.
          </p>
        ) : (
          <div className="divide-y divide-border-subtle">
            {visibleDays.map((day) => {
              const isOpen = Boolean(expandedDays[day.dateKey])
              const isToday = day.dateKey === todayKey
              return (
                <div key={day.dateKey} className="bg-surface">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => toggleDay(day.dateKey)}
                    className="w-full px-5 py-4 text-left hover:bg-canvas/70 transition-colors flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        aria-hidden="true"
                        className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-border-subtle bg-canvas text-xs font-bold text-abyssal transition-transform ${
                          isOpen ? 'rotate-90' : ''
                        }`}
                      >
                        ›
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-abyssal">
                            {formatDayHeading(day.dateKey)}
                          </span>
                          {isToday ? (
                            <span className="rounded border border-brand-border bg-brand-tint px-1.5 py-0.5 text-[10px] font-bold text-brand-primary-hover">
                              Hari Ini
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-xs text-ink-muted tabular-nums">
                          {day.transactionCount} transaksi · {day.newMemberCount} member baru
                          {day.renewCount > 0 ? ` · ${day.renewCount} perpanjang` : ''}
                          {day.visitorPeopleCount > 0 ? ` · ${day.visitorPeopleCount} harian` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-3 sm:gap-5 lg:text-right pl-9 lg:pl-0">
                      <div>
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                          Pendapatan
                        </p>
                        <p className="font-mono text-xs sm:text-sm font-bold text-abyssal tabular-nums">
                          {formatRupiah(day.totalIncome)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                          Pengeluaran
                        </p>
                        <p className="font-mono text-xs sm:text-sm font-bold text-signal-danger tabular-nums">
                          {day.totalExpense > 0 ? `-${formatRupiah(day.totalExpense)}` : 'Rp0'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                          Bersih
                        </p>
                        <p
                          className={`font-mono text-xs sm:text-sm font-extrabold tabular-nums ${
                            day.netBalance < 0 ? 'text-signal-danger' : 'text-signal-success'
                          }`}
                        >
                          {day.netBalance < 0 ? '-' : ''}
                          {formatRupiah(Math.abs(day.netBalance))}
                        </p>
                      </div>
                    </div>
                  </button>

                  {isOpen ? (
                    <div className="border-t border-border-subtle bg-canvas/55 px-5 py-4 space-y-4">
                      {/* Per-day category & payment summary */}
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="rounded border border-border-subtle bg-surface px-2.5 py-1 font-mono text-abyssal tabular-nums">
                          Tiket Harian: {formatRupiah(day.byCategory.tiketHarian)}
                        </span>
                        <span className="rounded border border-border-subtle bg-surface px-2.5 py-1 font-mono text-abyssal tabular-nums">
                          Membership: {formatRupiah(day.byCategory.membership)}
                        </span>
                        <span className="rounded border border-border-subtle bg-surface px-2.5 py-1 font-mono text-abyssal tabular-nums">
                          Belanja Kasir: {formatRupiah(day.byCategory.belanja)}
                        </span>
                        {day.manualIncomeTotal > 0 ? (
                          <span className="rounded border border-border-subtle bg-surface px-2.5 py-1 font-mono text-abyssal tabular-nums">
                            Pemasukan Manual: {formatRupiah(day.manualIncomeTotal)}
                          </span>
                        ) : null}
                        <span className="rounded border border-border-subtle bg-surface px-2.5 py-1 font-mono text-ink-muted tabular-nums">
                          Tunai {formatRupiah(day.byMethod.Tunai)} · QRIS {formatRupiah(day.byMethod.QRIS)} · Transfer {formatRupiah(day.byMethod.Transfer)}
                        </span>
                      </div>

                      {/* Transactions Detail */}
                      <div className="rounded-md border border-border-subtle bg-surface overflow-hidden">
                        <div className="border-b border-border-subtle bg-canvas/60 px-4 py-2.5 flex items-center justify-between">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-abyssal">
                            Detail Transaksi &amp; Belanja ({day.transactions.length})
                          </h3>
                        </div>
                        {day.transactions.length === 0 ? (
                          <p className="px-4 py-4 text-xs text-ink-muted">
                            Tidak ada transaksi kasir/tiket/membership pada hari ini.
                          </p>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse text-xs">
                              <thead>
                                <tr className="border-b border-border-subtle bg-canvas/40 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                                  <th className="py-2 px-3">Jam</th>
                                  <th className="py-2 px-3">Kategori</th>
                                  <th className="py-2 px-3">Pelanggan &amp; Rincian Item</th>
                                  <th className="py-2 px-3">Metode</th>
                                  <th className="py-2 px-3">Staf</th>
                                  <th className="py-2 px-3 text-right">Total</th>
                                  {onOpenSavedReceipt ? (
                                    <th className="py-2 px-3 text-right">Struk</th>
                                  ) : null}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-border-subtle">
                                {day.transactions.map((tx) => (
                                  <tr key={tx.id} className="hover:bg-canvas/40">
                                    <td className="py-2.5 px-3 font-mono text-ink-muted whitespace-nowrap tabular-nums">
                                      {formatTimeWib(tx.createdAt)}
                                    </td>
                                    <td className="py-2.5 px-3 whitespace-nowrap">
                                      <span className="rounded border border-border-subtle bg-canvas px-1.5 py-0.5 text-[11px] font-semibold text-abyssal">
                                        {tx.category}
                                      </span>
                                    </td>
                                    <td className="py-2.5 px-3">
                                      <div className="font-semibold text-abyssal">
                                        {tx.customerName || 'Tamu'}{' '}
                                        <span className="font-mono font-normal text-[11px] text-ink-muted">
                                          ({tx.receiptNo})
                                        </span>
                                      </div>
                                      {Array.isArray(tx.items) && tx.items.length > 0 ? (
                                        <p className="text-[11px] text-ink-muted mt-0.5">
                                          {tx.items
                                            .map((item) => `${item.name} x${item.qty}`)
                                            .join(', ')}
                                        </p>
                                      ) : null}
                                    </td>
                                    <td className="py-2.5 px-3 whitespace-nowrap text-abyssal">
                                      {tx.paymentMethod}
                                    </td>
                                    <td className="py-2.5 px-3 whitespace-nowrap text-ink-muted">
                                      {tx.recordedByName || '-'}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono font-bold text-abyssal whitespace-nowrap tabular-nums">
                                      <div>{formatRupiah(tx.totalAmount)}</div>
                                      {Number(tx.discountAmount || 0) > 0 ? (
                                        <span className="mt-0.5 inline-block rounded border border-emerald-200 bg-emerald-50 px-1 py-0.5 text-[10px] font-semibold text-emerald-700">
                                          Diskon -{formatRupiah(tx.discountAmount)}
                                        </span>
                                      ) : null}
                                    </td>
                                    {onOpenSavedReceipt ? (
                                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                        <button
                                          type="button"
                                          onClick={() => onOpenSavedReceipt(tx)}
                                          className="min-h-[28px] rounded border border-border-subtle bg-surface px-2 text-[11px] font-semibold text-abyssal hover:bg-surface-muted"
                                        >
                                          {t(lang, 'receipt')}
                                        </button>
                                      </td>
                                    ) : null}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>

                      {/* New Members Registered on this Day */}
                      {day.newMembers.length > 0 ? (
                        <div className="rounded-md border border-border-subtle bg-surface overflow-hidden">
                          <div className="border-b border-border-subtle bg-canvas/60 px-4 py-2.5">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-abyssal">
                              Member Baru Terdaftar ({day.newMembers.length})
                            </h3>
                          </div>
                          <ul className="divide-y divide-border-subtle text-xs">
                            {day.newMembers.map((m) => (
                              <li
                                key={m.id}
                                className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2"
                              >
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono font-semibold text-brand-primary-hover">
                                    {m.memberCode}
                                  </span>
                                  <span className="font-semibold text-abyssal">{m.name}</span>
                                  {m.isFree ? (
                                    <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                                      Free · Perumahan
                                    </span>
                                  ) : null}
                                </div>
                                <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                                  Aktif: {formatDate(m.startDate)} – {formatDate(m.endDate)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : null}

                      {/* Manual Incomes & Expenses */}
                      {day.manualIncomes.length > 0 || day.expenses.length > 0 ? (
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                          {day.expenses.length > 0 ? (
                            <div className="rounded-md border border-border-subtle bg-surface overflow-hidden">
                              <div className="border-b border-border-subtle bg-canvas/60 px-4 py-2.5">
                                <h3 className="text-xs font-bold uppercase tracking-wider text-signal-danger">
                                  Pengeluaran ({day.expenses.length})
                                </h3>
                              </div>
                              <ul className="divide-y divide-border-subtle text-xs">
                                {day.expenses.map((exp) => (
                                  <li
                                    key={exp.id}
                                    className="px-4 py-2.5 flex items-center justify-between gap-3"
                                  >
                                    <div className="min-w-0">
                                      <p className="font-semibold text-abyssal truncate">
                                        {exp.title}
                                      </p>
                                      <p className="text-[11px] text-ink-muted">
                                        {exp.source} · {exp.category} · {exp.paymentMethod}
                                        {exp.recordedByName ? ` · ${exp.recordedByName}` : ''}
                                      </p>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                      {exp.receiptUrl && onViewReceiptUrl ? (
                                        <button
                                          type="button"
                                          onClick={() => onViewReceiptUrl(exp.receiptUrl)}
                                          className="min-h-[26px] rounded border border-border-subtle bg-canvas px-2 text-[10px] font-semibold text-abyssal hover:bg-surface-muted"
                                        >
                                          Nota
                                        </button>
                                      ) : null}
                                      <span className="font-mono font-bold text-signal-danger tabular-nums">
                                        -{formatRupiah(exp.amount)}
                                      </span>
                                    </div>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ) : null}

                          {day.manualIncomes.length > 0 ? (
                            <div className="rounded-md border border-border-subtle bg-surface overflow-hidden">
                              <div className="border-b border-border-subtle bg-canvas/60 px-4 py-2.5">
                                <h3 className="text-xs font-bold uppercase tracking-wider text-signal-success">
                                  Pemasukan Manual ({day.manualIncomes.length})
                                </h3>
                              </div>
                              <ul className="divide-y divide-border-subtle text-xs">
                                {day.manualIncomes.map((inc) => (
                                  <li
                                    key={inc.id}
                                    className="px-4 py-2.5 flex items-center justify-between gap-3"
                                  >
                                    <div className="min-w-0">
                                      <p className="font-semibold text-abyssal truncate">
                                        {inc.title}
                                      </p>
                                      <p className="text-[11px] text-ink-muted">
                                        {inc.category} · {inc.paymentMethod}
                                        {inc.recordedByName ? ` · ${inc.recordedByName}` : ''}
                                      </p>
                                    </div>
                                    <span className="font-mono font-bold text-signal-success tabular-nums shrink-0">
                                      +{formatRupiah(inc.amount)}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
