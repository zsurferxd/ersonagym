import { useEffect, useMemo, useState } from 'react'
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

function TxCategoryCard({ title, countLabel, subtotal, emptyText, rows, renderRow }) {
  return (
    <div className="h-[320px] rounded-md border border-border-subtle bg-surface overflow-hidden flex flex-col">
      <div className="shrink-0 border-b border-border-subtle bg-canvas/70 px-4 py-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h3 className="text-xs font-bold uppercase tracking-wider text-abyssal truncate">
            {title}
          </h3>
          <span className="text-[11px] font-medium text-ink-muted whitespace-nowrap">
            ({countLabel})
          </span>
        </div>
        <span className="font-mono text-xs font-bold text-abyssal tabular-nums whitespace-nowrap">
          {formatRupiah(subtotal)}
        </span>
      </div>

      {rows.length === 0 ? (
        <div className="flex-1 flex items-center justify-center px-4 py-6 text-center text-xs text-ink-muted">
          {emptyText}
        </div>
      ) : (
        <ul className="flex-1 overflow-y-auto divide-y divide-border-subtle text-xs">
          {rows.map(renderRow)}
        </ul>
      )}
    </div>
  )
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
  focusedDate = null,
  onOpenSavedReceipt,
  onViewReceiptUrl,
}) {
  const [onlyActiveDays, setOnlyActiveDays] = useState(false)
  const [expandedDays, setExpandedDays] = useState({})

  useEffect(() => {
    if (!focusedDate) return
    const el = document.getElementById(`bookkeeping-day-${focusedDate}`)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [focusedDate])

  const isDayOpen = (dateKey) =>
    Object.prototype.hasOwnProperty.call(expandedDays, dateKey)
      ? Boolean(expandedDays[dateKey])
      : dateKey === focusedDate

  const { days } = useMemo(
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
    setExpandedDays((prev) => {
      const current = Object.prototype.hasOwnProperty.call(prev, dateKey)
        ? Boolean(prev[dateKey])
        : dateKey === focusedDate
      return { ...prev, [dateKey]: !current }
    })
  }

  const allExpanded =
    visibleDays.length > 0 && visibleDays.every((d) => isDayOpen(d.dateKey))

  const handleToggleAll = () => {
    const next = {}
    visibleDays.forEach((d) => {
      next[d.dateKey] = !allExpanded
    })
    setExpandedDays(next)
  }

  return (
    <section
      id="daily-bookkeeping-section"
      className="rounded-lg border border-border-subtle bg-surface overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-5 py-4">
        <div>
          <h2 className="text-base font-bold text-abyssal">
            Pembukuan Per Hari ({visibleDays.length} hari)
          </h2>
          <p className="text-xs text-ink-muted mt-0.5">
            Klik baris tanggal untuk membuka rincian Membership, Belanja Kasir, Pengunjung Harian, dan Pengeluaran.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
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
            const isOpen = isDayOpen(day.dateKey)
            const isToday = day.dateKey === todayKey
            const membershipTxs = day.transactions.filter((tx) => tx.category === 'Membership')
            const posTxs = day.transactions.filter((tx) => tx.category === 'Belanja')
            const dailyTxs = day.transactions.filter((tx) => tx.category === 'Tiket Harian')
            const freeNewMembers = day.newMembers.filter((m) => m.isFree)

            return (
              <div
                key={day.dateKey}
                id={`bookkeeping-day-${day.dateKey}`}
                className="bg-surface"
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => toggleDay(day.dateKey)}
                  className={`w-full px-5 py-3.5 text-left transition-colors flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 ${
                    day.hasActivity ? 'hover:bg-canvas/70' : 'bg-canvas/25 hover:bg-canvas/50'
                  }`}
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
                        <span
                          className={`text-sm font-bold ${
                            day.hasActivity ? 'text-abyssal' : 'text-ink-muted'
                          }`}
                        >
                          {formatDayHeading(day.dateKey)}
                        </span>
                        {isToday ? (
                          <span className="rounded border border-brand-border bg-brand-tint px-1.5 py-0.5 text-[10px] font-bold text-brand-primary-hover">
                            Hari Ini
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 text-xs text-ink-muted tabular-nums">
                        {day.hasActivity ? (
                          <>
                            {day.transactionCount} transaksi · {day.newMemberCount} member baru
                            {day.renewCount > 0 ? ` · ${day.renewCount} perpanjang` : ''}
                            {day.visitorPeopleCount > 0 ? ` · ${day.visitorPeopleCount} harian` : ''}
                          </>
                        ) : (
                          'Tidak ada aktivitas'
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-3 sm:gap-6 lg:text-right pl-9 lg:pl-0">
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
                          day.netBalance < 0
                            ? 'text-signal-danger'
                            : day.netBalance > 0
                              ? 'text-signal-success'
                              : 'text-ink-muted'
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
                    {/* Separated Summary: Sumber Pendapatan vs Metode Pembayaran */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                      <div className="rounded-md border border-border-subtle bg-surface p-3.5 space-y-2">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                          Sumber Pendapatan
                        </p>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                          <div className="rounded border border-border-subtle bg-canvas px-2.5 py-2">
                            <p className="text-[10px] font-medium text-ink-muted">Membership</p>
                            <p className="mt-0.5 font-mono font-bold text-abyssal tabular-nums">
                              {formatRupiah(day.byCategory.membership)}
                            </p>
                          </div>
                          <div className="rounded border border-border-subtle bg-canvas px-2.5 py-2">
                            <p className="text-[10px] font-medium text-ink-muted">Belanja Kasir</p>
                            <p className="mt-0.5 font-mono font-bold text-abyssal tabular-nums">
                              {formatRupiah(day.byCategory.belanja)}
                            </p>
                          </div>
                          <div className="rounded border border-border-subtle bg-canvas px-2.5 py-2">
                            <p className="text-[10px] font-medium text-ink-muted">Tiket Harian</p>
                            <p className="mt-0.5 font-mono font-bold text-abyssal tabular-nums">
                              {formatRupiah(day.byCategory.tiketHarian)}
                            </p>
                          </div>
                          {day.manualIncomeTotal > 0 ? (
                            <div className="rounded border border-border-subtle bg-canvas px-2.5 py-2">
                              <p className="text-[10px] font-medium text-ink-muted">Pemasukan Manual</p>
                              <p className="mt-0.5 font-mono font-bold text-signal-success tabular-nums">
                                {formatRupiah(day.manualIncomeTotal)}
                              </p>
                            </div>
                          ) : null}
                        </div>
                      </div>

                      <div className="rounded-md border border-border-subtle bg-surface p-3.5 space-y-2">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                          Metode Pembayaran (Transaksi)
                        </p>
                        <div className="grid grid-cols-3 gap-2 text-xs">
                          <div className="rounded border border-border-subtle bg-canvas px-2.5 py-2">
                            <p className="text-[10px] font-medium text-ink-muted">Tunai</p>
                            <p className="mt-0.5 font-mono font-bold text-abyssal tabular-nums">
                              {formatRupiah(day.byMethod.Tunai)}
                            </p>
                          </div>
                          <div className="rounded border border-border-subtle bg-canvas px-2.5 py-2">
                            <p className="text-[10px] font-medium text-ink-muted">QRIS</p>
                            <p className="mt-0.5 font-mono font-bold text-abyssal tabular-nums">
                              {formatRupiah(day.byMethod.QRIS)}
                            </p>
                          </div>
                          <div className="rounded border border-border-subtle bg-canvas px-2.5 py-2">
                            <p className="text-[10px] font-medium text-ink-muted">Transfer</p>
                            <p className="mt-0.5 font-mono font-bold text-abyssal tabular-nums">
                              {formatRupiah(day.byMethod.Transfer)}
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* 3 Distinct Transaction Cards */}
                    <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 items-stretch">
                      {/* Card 1: Membership (Baru & Perpanjang + Free) */}
                      <TxCategoryCard
                        title="Membership"
                        countLabel={`${membershipTxs.length + freeNewMembers.length}`}
                        subtotal={day.byCategory.membership}
                        emptyText="Tidak ada pendaftaran atau perpanjangan member hari ini."
                        rows={[
                          ...membershipTxs.map((tx) => ({ kind: 'tx', data: tx })),
                          ...freeNewMembers.map((m) => ({ kind: 'free', data: m })),
                        ]}
                        renderRow={(entry) => {
                          if (entry.kind === 'free') {
                            const m = entry.data
                            return (
                              <li
                                key={`free-${m.id}`}
                                className="px-4 py-3 flex items-start justify-between gap-3"
                              >
                                <div className="min-w-0 space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-mono text-[11px] text-ink-muted">
                                      {formatTimeWib(m.createdAt)}
                                    </span>
                                    <span className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">
                                      Free
                                    </span>
                                    <span className="font-semibold text-abyssal">{m.name}</span>
                                  </div>
                                  <p className="text-[11px] text-ink-muted font-mono">
                                    {m.memberCode} · {formatDate(m.startDate)} – {formatDate(m.endDate)}
                                  </p>
                                </div>
                                <span className="font-mono font-bold text-abyssal whitespace-nowrap">
                                  Rp0
                                </span>
                              </li>
                            )
                          }

                          const tx = entry.data
                          const itemName = tx.items?.[0]?.name || 'Membership'
                          const isRenew = itemName.toLowerCase().includes('perpanjang')
                          return (
                            <li
                              key={tx.id}
                              className="px-4 py-3 flex items-start justify-between gap-3 hover:bg-canvas/40"
                            >
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-mono text-[11px] text-ink-muted">
                                    {formatTimeWib(tx.createdAt)}
                                  </span>
                                  <span
                                    className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${
                                      isRenew
                                        ? 'border-border-subtle bg-canvas text-abyssal'
                                        : 'border-brand-border bg-brand-tint text-brand-primary-hover'
                                    }`}
                                  >
                                    {isRenew ? 'Perpanjang' : 'Baru'}
                                  </span>
                                  <span className="font-semibold text-abyssal truncate">
                                    {tx.customerName || 'Member'}
                                  </span>
                                </div>
                                <p className="text-[11px] text-ink-muted">
                                  {itemName} · {tx.paymentMethod}
                                  {tx.recordedByName ? ` · ${tx.recordedByName}` : ''}
                                </p>
                              </div>
                              <div className="text-right shrink-0 space-y-1">
                                <p className="font-mono font-bold text-abyssal tabular-nums">
                                  {formatRupiah(tx.totalAmount)}
                                </p>
                                {Number(tx.discountAmount || 0) > 0 ? (
                                  <span className="inline-block rounded border border-emerald-200 bg-emerald-50 px-1 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                                    -{formatRupiah(tx.discountAmount)}
                                  </span>
                                ) : null}
                                {onOpenSavedReceipt ? (
                                  <div>
                                    <button
                                      type="button"
                                      onClick={() => onOpenSavedReceipt(tx)}
                                      className="min-h-[26px] rounded border border-border-subtle bg-surface px-2 text-[10px] font-semibold text-abyssal hover:bg-surface-muted"
                                    >
                                      {t(lang, 'receipt')}
                                    </button>
                                  </div>
                                ) : null}
                              </div>
                            </li>
                          )
                        }}
                      />

                      {/* Card 2: Belanja Kasir */}
                      <TxCategoryCard
                        title="Belanja Kasir"
                        countLabel={`${posTxs.length} trx`}
                        subtotal={day.byCategory.belanja}
                        emptyText="Tidak ada transaksi belanja kasir hari ini."
                        rows={posTxs}
                        renderRow={(tx) => (
                          <li
                            key={tx.id}
                            className="px-4 py-3 flex items-start justify-between gap-3 hover:bg-canvas/40"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-[11px] text-ink-muted">
                                  {formatTimeWib(tx.createdAt)}
                                </span>
                                <span className="font-semibold text-abyssal truncate">
                                  {tx.customerName || 'Pelanggan Kasir'}
                                </span>
                              </div>
                              {Array.isArray(tx.items) && tx.items.length > 0 ? (
                                <p className="text-[11px] font-medium text-abyssal/90">
                                  {tx.items
                                    .map((item) => `${item.name} x${item.qty}`)
                                    .join(', ')}
                                </p>
                              ) : null}
                              <p className="text-[11px] text-ink-muted">
                                {tx.paymentMethod}
                                {tx.recordedByName ? ` · ${tx.recordedByName}` : ''}
                              </p>
                            </div>
                            <div className="text-right shrink-0 space-y-1">
                              <p className="font-mono font-bold text-abyssal tabular-nums">
                                {formatRupiah(tx.totalAmount)}
                              </p>
                              {Number(tx.discountAmount || 0) > 0 ? (
                                <span className="inline-block rounded border border-emerald-200 bg-emerald-50 px-1 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                                  -{formatRupiah(tx.discountAmount)}
                                </span>
                              ) : null}
                              {onOpenSavedReceipt ? (
                                <div>
                                  <button
                                    type="button"
                                    onClick={() => onOpenSavedReceipt(tx)}
                                    className="min-h-[26px] rounded border border-border-subtle bg-surface px-2 text-[10px] font-semibold text-abyssal hover:bg-surface-muted"
                                  >
                                    {t(lang, 'receipt')}
                                  </button>
                                </div>
                              ) : null}
                            </div>
                          </li>
                        )}
                      />

                      {/* Card 3: Pengunjung Harian */}
                      <TxCategoryCard
                        title="Pengunjung Harian"
                        countLabel={`${day.visitorPeopleCount} org`}
                        subtotal={day.byCategory.tiketHarian}
                        emptyText="Tidak ada pengunjung harian hari ini."
                        rows={dailyTxs}
                        renderRow={(tx) => (
                          <li
                            key={tx.id}
                            className="px-4 py-3 flex items-start justify-between gap-3 hover:bg-canvas/40"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-[11px] text-ink-muted">
                                  {formatTimeWib(tx.createdAt)}
                                </span>
                                <span className="font-semibold text-abyssal truncate">
                                  {tx.customerName || 'Pengunjung Harian'}
                                </span>
                              </div>
                              {Array.isArray(tx.items) && tx.items.length > 0 ? (
                                <p className="text-[11px] text-ink-muted">
                                  {tx.items
                                    .map((item) => `${item.name} x${item.qty}`)
                                    .join(', ')}
                                </p>
                              ) : null}
                              <p className="text-[11px] text-ink-muted">
                                {tx.paymentMethod}
                                {tx.recordedByName ? ` · ${tx.recordedByName}` : ''}
                              </p>
                            </div>
                            <div className="text-right shrink-0 space-y-1">
                              <p className="font-mono font-bold text-abyssal tabular-nums">
                                {formatRupiah(tx.totalAmount)}
                              </p>
                              {Number(tx.discountAmount || 0) > 0 ? (
                                <span className="inline-block rounded border border-emerald-200 bg-emerald-50 px-1 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                                  -{formatRupiah(tx.discountAmount)}
                                </span>
                              ) : null}
                              {onOpenSavedReceipt ? (
                                <div>
                                  <button
                                    type="button"
                                    onClick={() => onOpenSavedReceipt(tx)}
                                    className="min-h-[26px] rounded border border-border-subtle bg-surface px-2 text-[10px] font-semibold text-abyssal hover:bg-surface-muted"
                                  >
                                    {t(lang, 'receipt')}
                                  </button>
                                </div>
                              ) : null}
                            </div>
                          </li>
                        )}
                      />
                    </div>

                    {/* Expenses & Manual Incomes */}
                    {day.manualIncomes.length > 0 || day.expenses.length > 0 ? (
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        {day.expenses.length > 0 ? (
                          <div className="rounded-md border border-border-subtle bg-surface overflow-hidden">
                            <div className="border-b border-border-subtle bg-canvas/70 px-4 py-2.5 flex items-center justify-between">
                              <h3 className="text-xs font-bold uppercase tracking-wider text-signal-danger">
                                Pengeluaran ({day.expenses.length})
                              </h3>
                              <span className="font-mono text-xs font-bold text-signal-danger tabular-nums">
                                -{formatRupiah(day.totalExpense)}
                              </span>
                            </div>
                            <ul className="max-h-60 overflow-y-auto divide-y divide-border-subtle text-xs">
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
                            <div className="border-b border-border-subtle bg-canvas/70 px-4 py-2.5 flex items-center justify-between">
                              <h3 className="text-xs font-bold uppercase tracking-wider text-signal-success">
                                Pemasukan Manual ({day.manualIncomes.length})
                              </h3>
                              <span className="font-mono text-xs font-bold text-signal-success tabular-nums">
                                +{formatRupiah(day.manualIncomeTotal)}
                              </span>
                            </div>
                            <ul className="max-h-60 overflow-y-auto divide-y divide-border-subtle text-xs">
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
  )
}
