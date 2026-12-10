import { Fragment, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { buildDailyBookkeeping } from '../utils/bookkeeping'
import { formatDate, formatDateTime, formatRupiah } from '../utils/formatters'
import { DayDetailPanel } from './DayDetailPanel'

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

function formatMonthHeading(monthKey) {
  const dt = new Date(`${monthKey}-01T12:00:00+07:00`)
  if (Number.isNaN(dt.getTime())) return monthKey
  return new Intl.DateTimeFormat('id-ID', {
    month: 'long',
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

function formatSignedRupiah(value) {
  const n = Number(value || 0)
  return `${n < 0 ? '-' : ''}${formatRupiah(Math.abs(n))}`
}

export function DailyBookkeepingSection({
  lang = 'id',
  todayKey,
  startKey,
  endKey,
  periodLabel = '',
  transactions = [],
  members = [],
  visits = [],
  ledgerEntries = [],
  cashierExpenses = [],
  onOpenSavedReceipt,
  onViewReceiptUrl,
}) {
  const [onlyActiveDays, setOnlyActiveDays] = useState(false)
  const [yearlyViewMode, setYearlyViewMode] = useState('monthly') // 'monthly' | 'daily' (used when isMultiMonth)
  const [expandedDays, setExpandedDays] = useState({})
  const [expandedMonths, setExpandedMonths] = useState({})
  const [printJob, setPrintJob] = useState(null) // { mode: 'summary' | 'detailed', printedAt: string } | null
  const printMode = printJob?.mode || null

  useEffect(() => {
    if (!printJob) return undefined
    const handleAfterPrint = () => setPrintJob(null)
    window.addEventListener('afterprint', handleAfterPrint)
    const timer = window.setTimeout(() => {
      window.print()
    }, 60)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('afterprint', handleAfterPrint)
    }
  }, [printJob])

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

  const rangeBreakdown = useMemo(() => {
    return days.reduce(
      (acc, d) => {
        acc.membership += d.byCategory.membership
        acc.belanja += d.byCategory.belanja
        acc.tiketHarian += d.byCategory.tiketHarian
        acc.manualIncome += d.manualIncomeTotal
        acc.tunai += d.byMethod.Tunai
        acc.qris += d.byMethod.QRIS
        acc.transfer += d.byMethod.Transfer
        return acc
      },
      {
        membership: 0,
        belanja: 0,
        tiketHarian: 0,
        manualIncome: 0,
        tunai: 0,
        qris: 0,
        transfer: 0,
      }
    )
  }, [days])

  const isMultiMonth = startKey.slice(0, 7) !== endKey.slice(0, 7)
  const showMonthlyList = isMultiMonth && yearlyViewMode === 'monthly'

  const monthlyGroups = useMemo(() => {
    if (!isMultiMonth) return []
    const map = new Map()
    let runningYearBalance = 0
    for (const d of days) {
      const mKey = d.dateKey.slice(0, 7)
      if (!map.has(mKey)) {
        map.set(mKey, {
          monthKey: mKey,
          dateKey: `${mKey}-01`,
          activeDays: 0,
          transactionCount: 0,
          newMemberCount: 0,
          renewCount: 0,
          membershipCount: 0,
          visitorPeopleCount: 0,
          totalIncome: 0,
          totalExpense: 0,
          netBalance: 0,
          endingBalance: 0,
          runningYearBalance: 0,
          hasActivity: false,
          transactions: [],
          newMembers: [],
          manualIncomes: [],
          expenses: [],
          byCategory: { tiketHarian: 0, membership: 0, belanja: 0 },
          byMethod: { Tunai: 0, QRIS: 0, Transfer: 0 },
          incomeFromTx: 0,
          manualIncomeTotal: 0,
        })
      }
      const row = map.get(mKey)
      if (d.hasActivity) {
        row.activeDays += 1
        row.hasActivity = true
      }
      row.transactionCount += d.transactionCount
      row.newMemberCount += d.newMemberCount
      row.renewCount += d.renewCount
      row.membershipCount += d.newMemberCount + d.renewCount
      row.visitorPeopleCount += d.visitorPeopleCount
      row.totalIncome += d.totalIncome
      row.totalExpense += d.totalExpense
      row.netBalance += d.netBalance
      row.endingBalance = d.runningBalance
      row.transactions.push(...d.transactions)
      row.newMembers.push(...d.newMembers)
      row.manualIncomes.push(...d.manualIncomes)
      row.expenses.push(...d.expenses)
      row.byCategory.tiketHarian += d.byCategory.tiketHarian
      row.byCategory.membership += d.byCategory.membership
      row.byCategory.belanja += d.byCategory.belanja
      row.byMethod.Tunai += d.byMethod.Tunai
      row.byMethod.QRIS += d.byMethod.QRIS
      row.byMethod.Transfer += d.byMethod.Transfer
      row.incomeFromTx += d.incomeFromTx
      row.manualIncomeTotal += d.manualIncomeTotal
    }
    const list = Array.from(map.values())
    for (const row of list) {
      runningYearBalance += row.netBalance
      row.runningYearBalance = runningYearBalance
      row.transactions.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      row.newMembers.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      row.manualIncomes.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      row.expenses.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    }
    return list
  }, [days, isMultiMonth])

  const visibleDays = useMemo(
    () => (onlyActiveDays ? days.filter((d) => d.hasActivity) : days),
    [days, onlyActiveDays]
  )

  const visibleDaysByMonth = useMemo(() => {
    const groups = []
    const byKey = new Map()
    for (const day of visibleDays) {
      const mKey = day.dateKey.slice(0, 7)
      let group = byKey.get(mKey)
      if (!group) {
        group = {
          monthKey: mKey,
          days: [],
          activeDays: 0,
          totalIncome: 0,
          totalExpense: 0,
          netBalance: 0,
        }
        byKey.set(mKey, group)
        groups.push(group)
      }
      group.days.push(day)
      if (day.hasActivity) group.activeDays += 1
      group.totalIncome += day.totalIncome
      group.totalExpense += day.totalExpense
      group.netBalance += day.netBalance
    }
    return groups
  }, [visibleDays])

  const visibleMonths = useMemo(
    () => (onlyActiveDays ? monthlyGroups.filter((m) => m.hasActivity) : monthlyGroups),
    [monthlyGroups, onlyActiveDays]
  )

  const isDayOpen = (dateKey) => Boolean(expandedDays[dateKey])
  const isMonthOpen = (monthKey) => Boolean(expandedMonths[monthKey])

  const toggleDay = (dateKey) => {
    setExpandedDays((prev) => ({
      ...prev,
      [dateKey]: !prev[dateKey],
    }))
  }

  const toggleMonth = (monthKey) => {
    setExpandedMonths((prev) => ({
      ...prev,
      [monthKey]: !prev[monthKey],
    }))
  }

  const expandAllActive = () => {
    if (showMonthlyList) {
      const next = {}
      visibleMonths.forEach((m) => {
        if (m.hasActivity) next[m.monthKey] = true
      })
      setExpandedMonths(next)
      return
    }
    const next = {}
    visibleDays.forEach((d) => {
      if (d.hasActivity) next[d.dateKey] = true
    })
    setExpandedDays(next)
  }

  const collapseAll = () => {
    if (showMonthlyList) {
      setExpandedMonths({})
      return
    }
    const next = {}
    visibleDays.forEach((d) => {
      next[d.dateKey] = false
    })
    setExpandedDays(next)
  }

  const startPrint = (mode) => {
    setPrintJob({ mode, printedAt: new Date().toISOString() })
  }

  const resolvedPeriodText = periodLabel || `${startKey} s/d ${endKey}`

  return (
    <div className="space-y-4">
      {/* Main Bookkeeping Card */}
      <section className="rounded-lg border border-border-subtle bg-surface overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-abyssal">
              {showMonthlyList
                ? `Pembukuan Bulanan · ${resolvedPeriodText} (${visibleMonths.length} bulan)`
                : `Pembukuan Harian · ${resolvedPeriodText} (${visibleDays.length} hari)`}
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              {showMonthlyList
                ? 'Klik baris bulan untuk membuka rincian transaksi bulan tersebut. Total Saldo terakumulasi sepanjang tahun.'
                : 'Klik baris tanggal untuk membuka detail transaksi. Total Saldo terakumulasi harian & reset tiap awal bulan.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isMultiMonth ? (
              <div className="inline-flex rounded-md border border-border-subtle bg-canvas p-0.5 gap-0.5">
                <button
                  type="button"
                  onClick={() => setYearlyViewMode('monthly')}
                  className={`min-h-[30px] rounded px-2.5 text-xs font-semibold ${
                    yearlyViewMode === 'monthly'
                      ? 'bg-abyssal text-white'
                      : 'text-ink-muted hover:text-abyssal'
                  }`}
                >
                  Rekap Per Bulan
                </button>
                <button
                  type="button"
                  onClick={() => setYearlyViewMode('daily')}
                  className={`min-h-[30px] rounded px-2.5 text-xs font-semibold ${
                    yearlyViewMode === 'daily'
                      ? 'bg-abyssal text-white'
                      : 'text-ink-muted hover:text-abyssal'
                  }`}
                >
                  List Per Hari
                </button>
              </div>
            ) : null}
            <label className="inline-flex items-center gap-2 rounded-md border border-border-subtle bg-canvas px-3 min-h-[34px] text-xs font-semibold text-abyssal cursor-pointer select-none">
              <input
                type="checkbox"
                checked={onlyActiveDays}
                onChange={(e) => setOnlyActiveDays(e.target.checked)}
                className="accent-brand-primary"
              />
              {showMonthlyList ? 'Hanya bulan ada aktivitas' : 'Hanya hari ada aktivitas'}
            </label>
            <button
              type="button"
              onClick={expandAllActive}
              className="min-h-[34px] rounded-md border border-border-subtle bg-surface px-3 text-xs font-semibold text-abyssal hover:bg-surface-muted"
            >
              Buka Semua
            </button>
            <button
              type="button"
              onClick={collapseAll}
              className="min-h-[34px] rounded-md border border-border-subtle bg-surface px-3 text-xs font-semibold text-ink-muted hover:text-abyssal hover:bg-surface-muted"
            >
              Tutup Semua
            </button>
            <button
              type="button"
              disabled={showMonthlyList ? visibleMonths.length === 0 : visibleDays.length === 0}
              onClick={() => startPrint('summary')}
              className="min-h-[34px] rounded-md border border-brand-border bg-brand-tint px-3 text-xs font-semibold text-brand-primary-hover hover:bg-brand-primary hover:text-white disabled:opacity-50"
            >
              PDF Ringkas
            </button>
            <button
              type="button"
              disabled={showMonthlyList ? visibleMonths.length === 0 : visibleDays.length === 0}
              onClick={() => startPrint('detailed')}
              className="min-h-[34px] rounded-md bg-abyssal px-3 text-xs font-semibold text-white hover:bg-abyssal/90 disabled:opacity-50"
            >
              PDF Rinci
            </button>
          </div>
        </div>

        {showMonthlyList ? (
          visibleMonths.length === 0 ? (
            <p className="p-8 text-center text-sm text-ink-muted">
              Tidak ada catatan aktivitas pada tahun ini.
            </p>
          ) : (
            <div className="divide-y divide-border-subtle">
              {visibleMonths.map((month) => {
                const isOpen = isMonthOpen(month.monthKey)
                const isCurrentMonth = month.monthKey === todayKey.slice(0, 7)

                return (
                  <div key={month.monthKey}>
                    <button
                      type="button"
                      onClick={() => toggleMonth(month.monthKey)}
                      aria-expanded={isOpen}
                      className="w-full text-left px-5 py-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 transition-colors hover:bg-canvas/70"
                    >
                      <div className="flex items-start sm:items-center gap-3 min-w-0">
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
                                month.hasActivity ? 'text-abyssal' : 'text-ink-muted'
                              }`}
                            >
                              {formatMonthHeading(month.monthKey)}
                            </span>
                            {isCurrentMonth ? (
                              <span className="rounded border border-brand-border bg-brand-tint px-1.5 py-0.5 text-[10px] font-bold text-brand-primary-hover">
                                Bulan Ini
                              </span>
                            ) : null}
                          </div>
                          <p className="mt-0.5 text-xs text-ink-muted tabular-nums">
                            {month.hasActivity ? (
                              <>
                                {month.activeDays} hari aktif · {month.transactionCount} transaksi ·{' '}
                                {month.membershipCount} membership
                                {month.visitorPeopleCount > 0
                                  ? ` · ${month.visitorPeopleCount} pengunjung harian`
                                  : ''}
                              </>
                            ) : (
                              'Tidak ada aktivitas'
                            )}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-6 lg:w-[540px] lg:shrink-0 lg:text-right pl-9 lg:pl-0">
                        <div className="min-w-0">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                            Pendapatan
                          </p>
                          <p className="mt-0.5 font-mono text-xs sm:text-sm font-bold text-abyssal tabular-nums whitespace-nowrap">
                            {formatRupiah(month.totalIncome)}
                          </p>
                        </div>
                        <div className="min-w-0">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                            Pengeluaran
                          </p>
                          <p className="mt-0.5 font-mono text-xs sm:text-sm font-bold text-signal-danger tabular-nums whitespace-nowrap">
                            {month.totalExpense > 0 ? `-${formatRupiah(month.totalExpense)}` : 'Rp 0'}
                          </p>
                        </div>
                        <div className="min-w-0">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                            Bersih
                          </p>
                          <p
                            className={`mt-0.5 font-mono text-xs sm:text-sm font-bold tabular-nums whitespace-nowrap ${
                              month.netBalance < 0
                                ? 'text-signal-danger'
                                : month.netBalance > 0
                                  ? 'text-signal-success'
                                  : 'text-ink-muted'
                            }`}
                          >
                            {formatSignedRupiah(month.netBalance)}
                          </p>
                        </div>
                        <div className="min-w-0">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                            Total Saldo
                          </p>
                          <p
                            className={`mt-0.5 font-mono text-xs sm:text-sm font-extrabold tabular-nums whitespace-nowrap ${
                              month.runningYearBalance < 0 ? 'text-signal-danger' : 'text-abyssal'
                            }`}
                          >
                            {formatSignedRupiah(month.runningYearBalance)}
                          </p>
                        </div>
                      </div>
                    </button>

                    {isOpen ? (
                      <div className="border-t border-border-subtle bg-canvas/55 px-5 py-4">
                        <DayDetailPanel
                          day={month}
                          lang={lang}
                          onOpenSavedReceipt={onOpenSavedReceipt}
                          onViewReceiptUrl={onViewReceiptUrl}
                        />
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>
          )
        ) : visibleDays.length === 0 ? (
          <p className="p-8 text-center text-sm text-ink-muted">
            Tidak ada catatan aktivitas pada periode ini.
          </p>
        ) : isMultiMonth ? (
          <div className="bg-canvas/55 py-4 px-4 space-y-5">
            {visibleDaysByMonth.map((group) => (
              <div
                key={group.monthKey}
                className="rounded-lg border border-border-subtle bg-surface overflow-hidden"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-canvas px-5 py-2.5">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-extrabold uppercase tracking-wider text-abyssal">
                      {formatMonthHeading(group.monthKey)}
                    </span>
                    <span className="text-[11px] text-ink-muted tabular-nums">
                      ({group.days.length} hari · {group.activeDays} aktif)
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums">
                    <span className="text-abyssal">
                      Masuk: <strong>{formatRupiah(group.totalIncome)}</strong>
                    </span>
                    <span className="text-signal-danger">
                      Keluar:{' '}
                      <strong>
                        {group.totalExpense > 0 ? `-${formatRupiah(group.totalExpense)}` : 'Rp 0'}
                      </strong>
                    </span>
                    <span
                      className={
                        group.netBalance < 0
                          ? 'text-signal-danger'
                          : group.netBalance > 0
                            ? 'text-signal-success'
                            : 'text-ink-muted'
                      }
                    >
                      Bersih: <strong>{formatSignedRupiah(group.netBalance)}</strong>
                    </span>
                  </div>
                </div>
                <div className="divide-y divide-border-subtle">
                  {group.days.map((day) => {
                    const isOpen = isDayOpen(day.dateKey)
                    const isToday = day.dateKey === todayKey

                    return (
                      <div key={day.dateKey} id={`bookkeeping-day-${day.dateKey}`}>
                        <button
                          type="button"
                          onClick={() => toggleDay(day.dateKey)}
                          aria-expanded={isOpen}
                          className="w-full text-left px-5 py-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 transition-colors hover:bg-canvas/70"
                        >
                          <div className="flex items-start sm:items-center gap-3 min-w-0">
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
                                    {day.transactionCount} transaksi · {day.newMemberCount + day.renewCount} membership
                                    {day.visitorPeopleCount > 0 ? ` · ${day.visitorPeopleCount} pengunjung harian` : ''}
                                  </>
                                ) : (
                                  'Tidak ada aktivitas'
                                )}
                              </p>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-6 lg:w-[540px] lg:shrink-0 lg:text-right pl-9 lg:pl-0">
                            <div className="min-w-0">
                              <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                                Pendapatan
                              </p>
                              <p className="mt-0.5 font-mono text-xs sm:text-sm font-bold text-abyssal tabular-nums whitespace-nowrap">
                                {formatRupiah(day.totalIncome)}
                              </p>
                            </div>
                            <div className="min-w-0">
                              <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                                Pengeluaran
                              </p>
                              <p className="mt-0.5 font-mono text-xs sm:text-sm font-bold text-signal-danger tabular-nums whitespace-nowrap">
                                {day.totalExpense > 0 ? `-${formatRupiah(day.totalExpense)}` : 'Rp 0'}
                              </p>
                            </div>
                            <div className="min-w-0">
                              <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                                Bersih
                              </p>
                              <p
                                className={`mt-0.5 font-mono text-xs sm:text-sm font-bold tabular-nums whitespace-nowrap ${
                                  day.netBalance < 0
                                    ? 'text-signal-danger'
                                    : day.netBalance > 0
                                      ? 'text-signal-success'
                                      : 'text-ink-muted'
                                }`}
                              >
                                {formatSignedRupiah(day.netBalance)}
                              </p>
                            </div>
                            <div className="min-w-0">
                              <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                                Total Saldo
                              </p>
                              <p
                                className={`mt-0.5 font-mono text-xs sm:text-sm font-extrabold tabular-nums whitespace-nowrap ${
                                  day.runningBalance < 0 ? 'text-signal-danger' : 'text-abyssal'
                                }`}
                              >
                                {formatSignedRupiah(day.runningBalance)}
                              </p>
                            </div>
                          </div>
                        </button>

                        {isOpen ? (
                          <div className="border-t border-border-subtle bg-canvas/55 px-5 py-4">
                            <DayDetailPanel
                              day={day}
                              lang={lang}
                              onOpenSavedReceipt={onOpenSavedReceipt}
                              onViewReceiptUrl={onViewReceiptUrl}
                            />
                          </div>
                        ) : null}
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="divide-y divide-border-subtle">
            {visibleDays.map((day) => {
              const isOpen = isDayOpen(day.dateKey)
              const isToday = day.dateKey === todayKey

              return (
                <div key={day.dateKey} id={`bookkeeping-day-${day.dateKey}`}>
                  <button
                    type="button"
                    onClick={() => toggleDay(day.dateKey)}
                    aria-expanded={isOpen}
                    className="w-full text-left px-5 py-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 transition-colors hover:bg-canvas/70"
                  >
                    <div className="flex items-start sm:items-center gap-3 min-w-0">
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
                              {day.transactionCount} transaksi · {day.newMemberCount + day.renewCount} membership
                              {day.visitorPeopleCount > 0 ? ` · ${day.visitorPeopleCount} pengunjung harian` : ''}
                            </>
                          ) : (
                            'Tidak ada aktivitas'
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-6 lg:w-[540px] lg:shrink-0 lg:text-right pl-9 lg:pl-0">
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                          Pendapatan
                        </p>
                        <p className="mt-0.5 font-mono text-xs sm:text-sm font-bold text-abyssal tabular-nums whitespace-nowrap">
                          {formatRupiah(day.totalIncome)}
                        </p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                          Pengeluaran
                        </p>
                        <p className="mt-0.5 font-mono text-xs sm:text-sm font-bold text-signal-danger tabular-nums whitespace-nowrap">
                          {day.totalExpense > 0 ? `-${formatRupiah(day.totalExpense)}` : 'Rp 0'}
                        </p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                          Bersih
                        </p>
                        <p
                          className={`mt-0.5 font-mono text-xs sm:text-sm font-bold tabular-nums whitespace-nowrap ${
                            day.netBalance < 0
                              ? 'text-signal-danger'
                              : day.netBalance > 0
                                ? 'text-signal-success'
                                : 'text-ink-muted'
                          }`}
                        >
                          {formatSignedRupiah(day.netBalance)}
                        </p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                          Total Saldo
                        </p>
                        <p
                          className={`mt-0.5 font-mono text-xs sm:text-sm font-extrabold tabular-nums whitespace-nowrap ${
                            day.runningBalance < 0 ? 'text-signal-danger' : 'text-abyssal'
                          }`}
                        >
                          {formatSignedRupiah(day.runningBalance)}
                        </p>
                      </div>
                    </div>
                  </button>

                  {isOpen ? (
                    <div className="border-t border-border-subtle bg-canvas/55 px-5 py-4">
                      <DayDetailPanel
                        day={day}
                        lang={lang}
                        onOpenSavedReceipt={onOpenSavedReceipt}
                        onViewReceiptUrl={onViewReceiptUrl}
                      />
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>
        )}

        {printMode
          ? createPortal(
              <div
                id="bookkeeping-print-sheet"
                className="hidden text-[11px] leading-snug text-black"
              >
                {/* Kop Laporan Resmi */}
                <div className="text-center border-b-[3px] border-double border-black pb-2.5 mb-3">
                  <p className="text-[18px] font-bold tracking-[0.18em] uppercase text-black">
                    COSTA GYM
                  </p>
                  <p className="text-[13px] font-bold uppercase tracking-[0.06em] text-black mt-0.5">
                    LAPORAN PEMBUKUAN KEUANGAN ({printMode === 'detailed' ? 'RINCI' : 'RINGKAS'})
                  </p>
                  <p className="text-[10.5px] text-slate-700 mt-0.5">
                    Periode: <span className="font-bold text-black">{resolvedPeriodText}</span>
                  </p>
                </div>

                {/* Metadata Dokumen */}
                <div className="grid grid-cols-2 gap-4 text-[10.5px] mb-3 pb-2 border-b border-slate-400">
                  <div className="space-y-0.5">
                    <p>
                      <span className="inline-block w-28 text-slate-700">Rentang Tanggal</span>:{' '}
                      <span className="font-bold text-black tabular-nums">
                        {formatDate(startKey)} s/d {formatDate(endKey)}
                      </span>
                    </p>
                    <p>
                      <span className="inline-block w-28 text-slate-700">Cakupan Data</span>:{' '}
                      <span className="font-bold text-black tabular-nums">
                        {showMonthlyList
                          ? `${visibleMonths.length} bulan`
                          : `${visibleDays.length} hari (${totals.activeDays} hari aktif)`}
                      </span>
                    </p>
                  </div>
                  <div className="space-y-0.5 text-right">
                    <p>
                      <span className="text-slate-700">Format Laporan: </span>
                      <span className="font-bold text-black">
                        {printMode === 'detailed'
                          ? 'Rinci per Hari & Transaksi'
                          : showMonthlyList
                            ? 'Rekapitulasi Bulanan'
                            : 'Rekapitulasi Harian'}
                      </span>
                    </p>
                    <p>
                      <span className="text-slate-700">Tanggal Cetak: </span>
                      <span className="font-bold text-black tabular-nums">
                        {formatDateTime(printJob?.printedAt)}
                      </span>
                    </p>
                  </div>
                </div>

                {/* Ringkasan Eksekutif Resmi */}
                <table className="w-full border-collapse border border-black mb-3 text-[10.5px] break-inside-avoid">
                  <thead>
                    <tr className="bg-slate-100 border-b border-black uppercase text-[9.5px] font-bold text-black">
                      <th className="border-r border-black px-2.5 py-1.5 text-left w-1/4">
                        Total Pendapatan
                      </th>
                      <th className="border-r border-black px-2.5 py-1.5 text-left w-1/4">
                        Total Pengeluaran
                      </th>
                      <th className="border-r border-black px-2.5 py-1.5 text-left w-1/4">
                        Saldo Bersih
                      </th>
                      <th className="px-2.5 py-1.5 text-left w-1/4">Aktivitas Member</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="border-r border-black px-2.5 py-2 align-top">
                        <p className="text-[13px] font-bold text-black tabular-nums">
                          {formatRupiah(totals.totalIncome)}
                        </p>
                        <p className="text-[9.5px] text-slate-700 mt-0.5">
                          {totals.transactionCount} transaksi · {totals.activeDays} hari aktif
                        </p>
                      </td>
                      <td className="border-r border-black px-2.5 py-2 align-top">
                        <p className="text-[13px] font-bold text-red-800 tabular-nums">
                          {formatRupiah(totals.totalExpense)}
                        </p>
                        <p className="text-[9.5px] text-slate-700 mt-0.5">
                          Buku Kas &amp; Pengeluaran Kasir
                        </p>
                      </td>
                      <td className="border-r border-black px-2.5 py-2 align-top">
                        <p className="text-[13px] font-bold text-black tabular-nums">
                          {formatSignedRupiah(totals.netBalance)}
                        </p>
                        <p className="text-[9.5px] text-slate-700 mt-0.5">
                          Pendapatan dikurangi pengeluaran
                        </p>
                      </td>
                      <td className="px-2.5 py-2 align-top">
                        <p className="text-[13px] font-bold text-black tabular-nums">
                          {totals.newMemberCount + totals.renewCount} Membership
                        </p>
                        <p className="text-[9.5px] text-slate-700 mt-0.5">
                          {totals.visitorPeopleCount} pengunjung harian
                        </p>
                      </td>
                    </tr>
                  </tbody>
                </table>

                {/* Rincian Sumber Pendapatan & Metode Pembayaran */}
                <table className="w-full border-collapse border border-black mb-3.5 text-[10px] break-inside-avoid">
                  <tbody>
                    <tr className="border-b border-slate-400">
                      <td className="bg-slate-100 font-bold uppercase px-2.5 py-1.5 w-44 border-r border-black">
                        Sumber Pendapatan
                      </td>
                      <td className="px-2.5 py-1.5 tabular-nums">
                        Membership: <strong>{formatRupiah(rangeBreakdown.membership)}</strong>
                        <span className="mx-2 text-slate-400">|</span>
                        Belanja Kasir: <strong>{formatRupiah(rangeBreakdown.belanja)}</strong>
                        <span className="mx-2 text-slate-400">|</span>
                        Pengunjung Harian:{' '}
                        <strong>{formatRupiah(rangeBreakdown.tiketHarian)}</strong>
                        {rangeBreakdown.manualIncome > 0 ? (
                          <>
                            <span className="mx-2 text-slate-400">|</span>
                            Manual: <strong>{formatRupiah(rangeBreakdown.manualIncome)}</strong>
                          </>
                        ) : null}
                      </td>
                    </tr>
                    <tr>
                      <td className="bg-slate-100 font-bold uppercase px-2.5 py-1.5 border-r border-black">
                        Metode Pembayaran
                      </td>
                      <td className="px-2.5 py-1.5 tabular-nums">
                        Tunai: <strong>{formatRupiah(rangeBreakdown.tunai)}</strong>
                        <span className="mx-2 text-slate-400">|</span>
                        QRIS: <strong>{formatRupiah(rangeBreakdown.qris)}</strong>
                        <span className="mx-2 text-slate-400">|</span>
                        Transfer: <strong>{formatRupiah(rangeBreakdown.transfer)}</strong>
                      </td>
                    </tr>
                  </tbody>
                </table>

                {printMode === 'summary' ? (
                  /* MODE 1: RINGKAS (Tabel Rekapitulasi Bulanan / Harian Resmi) */
                  <table className="w-full text-left border-collapse border border-black text-[10px]">
                    <thead>
                      <tr className="border-b-2 border-black bg-slate-100 uppercase text-[9px] font-bold text-black">
                        <th className="border-r border-slate-700 py-1.5 px-2">
                          {showMonthlyList ? 'Bulan' : 'Tanggal'}
                        </th>
                        <th className="border-r border-slate-700 py-1.5 px-1.5 text-right whitespace-nowrap">
                          Transaksi
                        </th>
                        <th className="border-r border-slate-700 py-1.5 px-1.5 text-right whitespace-nowrap">
                          Membership
                        </th>
                        <th className="border-r border-slate-700 py-1.5 px-1.5 text-right whitespace-nowrap">
                          Pengunjung Harian
                        </th>
                        <th className="border-r border-slate-700 py-1.5 px-2 text-right whitespace-nowrap">
                          Pendapatan
                        </th>
                        <th className="border-r border-slate-700 py-1.5 px-2 text-right whitespace-nowrap">
                          Pengeluaran
                        </th>
                        <th className="border-r border-slate-700 py-1.5 px-2 text-right whitespace-nowrap">
                          Bersih
                        </th>
                        <th className="py-1.5 px-2 text-right whitespace-nowrap">Total Saldo</th>
                      </tr>
                    </thead>
                    <tbody>
                      {showMonthlyList
                        ? visibleMonths.map((month) => (
                            <tr
                              key={month.monthKey}
                              className="border-b border-slate-400 break-inside-avoid"
                            >
                              <td className="border-r border-slate-400 py-1.5 px-2 font-bold whitespace-nowrap">
                                {formatMonthHeading(month.monthKey)}
                              </td>
                              <td className="border-r border-slate-400 py-1.5 px-1.5 text-right tabular-nums">
                                {month.transactionCount}
                              </td>
                              <td className="border-r border-slate-400 py-1.5 px-1.5 text-right tabular-nums">
                                {month.membershipCount}
                              </td>
                              <td className="border-r border-slate-400 py-1.5 px-1.5 text-right tabular-nums">
                                {month.visitorPeopleCount}
                              </td>
                              <td className="border-r border-slate-400 py-1.5 px-2 text-right font-bold tabular-nums whitespace-nowrap">
                                {formatRupiah(month.totalIncome)}
                              </td>
                              <td className="border-r border-slate-400 py-1.5 px-2 text-right text-red-800 tabular-nums whitespace-nowrap">
                                {month.totalExpense > 0
                                  ? `-${formatRupiah(month.totalExpense)}`
                                  : 'Rp 0'}
                              </td>
                              <td className="border-r border-slate-400 py-1.5 px-2 text-right tabular-nums whitespace-nowrap">
                                {formatSignedRupiah(month.netBalance)}
                              </td>
                              <td className="py-1.5 px-2 text-right font-bold tabular-nums whitespace-nowrap">
                                {formatSignedRupiah(month.runningYearBalance)}
                              </td>
                            </tr>
                          ))
                        : isMultiMonth
                          ? visibleDaysByMonth.map((group, groupIdx) => (
                              <Fragment key={group.monthKey}>
                                {groupIdx > 0 ? (
                                  <tr className="border-0">
                                    <td
                                      colSpan={8}
                                      className="h-3 border-x border-black bg-white p-0"
                                    />
                                  </tr>
                                ) : null}
                                <tr className="border-y border-black bg-slate-100 break-after-avoid">
                                  <td
                                    colSpan={4}
                                    className="border-r border-slate-700 py-1.5 px-2 font-bold uppercase tracking-wider text-[9.5px] text-black"
                                  >
                                    {formatMonthHeading(group.monthKey)}
                                    <span className="ml-1.5 font-normal normal-case text-slate-700">
                                      ({group.activeDays} hari aktif)
                                    </span>
                                  </td>
                                  <td className="border-r border-slate-700 py-1.5 px-2 text-right font-bold tabular-nums whitespace-nowrap text-black">
                                    {formatRupiah(group.totalIncome)}
                                  </td>
                                  <td className="border-r border-slate-700 py-1.5 px-2 text-right font-bold tabular-nums whitespace-nowrap text-red-800">
                                    {group.totalExpense > 0
                                      ? `-${formatRupiah(group.totalExpense)}`
                                      : 'Rp 0'}
                                  </td>
                                  <td className="border-r border-slate-700 py-1.5 px-2 text-right font-bold tabular-nums whitespace-nowrap text-black">
                                    {formatSignedRupiah(group.netBalance)}
                                  </td>
                                  <td className="py-1.5 px-2 text-right text-slate-600 whitespace-nowrap">
                                    —
                                  </td>
                                </tr>
                                {group.days.map((day) => (
                                  <tr
                                    key={day.dateKey}
                                    className="border-b border-slate-300 break-inside-avoid"
                                  >
                                    <td className="border-r border-slate-300 py-1.5 px-2 font-semibold whitespace-nowrap">
                                      {formatDayHeading(day.dateKey)}
                                    </td>
                                    <td className="border-r border-slate-300 py-1.5 px-1.5 text-right tabular-nums">
                                      {day.transactionCount}
                                    </td>
                                    <td className="border-r border-slate-300 py-1.5 px-1.5 text-right tabular-nums">
                                      {day.newMemberCount + day.renewCount}
                                    </td>
                                    <td className="border-r border-slate-300 py-1.5 px-1.5 text-right tabular-nums">
                                      {day.visitorPeopleCount}
                                    </td>
                                    <td className="border-r border-slate-300 py-1.5 px-2 text-right font-semibold tabular-nums whitespace-nowrap">
                                      {formatRupiah(day.totalIncome)}
                                    </td>
                                    <td className="border-r border-slate-300 py-1.5 px-2 text-right text-red-800 tabular-nums whitespace-nowrap">
                                      {day.totalExpense > 0
                                        ? `-${formatRupiah(day.totalExpense)}`
                                        : 'Rp 0'}
                                    </td>
                                    <td className="border-r border-slate-300 py-1.5 px-2 text-right tabular-nums whitespace-nowrap">
                                      {formatSignedRupiah(day.netBalance)}
                                    </td>
                                    <td className="py-1.5 px-2 text-right font-bold tabular-nums whitespace-nowrap">
                                      {formatSignedRupiah(day.runningBalance)}
                                    </td>
                                  </tr>
                                ))}
                              </Fragment>
                            ))
                          : visibleDays.map((day) => (
                              <tr
                                key={day.dateKey}
                                className="border-b border-slate-300 break-inside-avoid"
                              >
                                <td className="border-r border-slate-300 py-1.5 px-2 font-semibold whitespace-nowrap">
                                  {formatDayHeading(day.dateKey)}
                                </td>
                                <td className="border-r border-slate-300 py-1.5 px-1.5 text-right tabular-nums">
                                  {day.transactionCount}
                                </td>
                                <td className="border-r border-slate-300 py-1.5 px-1.5 text-right tabular-nums">
                                  {day.newMemberCount + day.renewCount}
                                </td>
                                <td className="border-r border-slate-300 py-1.5 px-1.5 text-right tabular-nums">
                                  {day.visitorPeopleCount}
                                </td>
                                <td className="border-r border-slate-300 py-1.5 px-2 text-right font-semibold tabular-nums whitespace-nowrap">
                                  {formatRupiah(day.totalIncome)}
                                </td>
                                <td className="border-r border-slate-300 py-1.5 px-2 text-right text-red-800 tabular-nums whitespace-nowrap">
                                  {day.totalExpense > 0
                                    ? `-${formatRupiah(day.totalExpense)}`
                                    : 'Rp 0'}
                                </td>
                                <td className="border-r border-slate-300 py-1.5 px-2 text-right tabular-nums whitespace-nowrap">
                                  {formatSignedRupiah(day.netBalance)}
                                </td>
                                <td className="py-1.5 px-2 text-right font-bold tabular-nums whitespace-nowrap">
                                  {formatSignedRupiah(day.runningBalance)}
                                </td>
                              </tr>
                            ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-black bg-slate-100 font-bold text-[10px]">
                        <td className="border-r border-slate-700 py-2 px-2 uppercase">TOTAL</td>
                        <td className="border-r border-slate-700 py-2 px-1.5 text-right tabular-nums">
                          {totals.transactionCount}
                        </td>
                        <td className="border-r border-slate-700 py-2 px-1.5 text-right tabular-nums">
                          {totals.newMemberCount + totals.renewCount}
                        </td>
                        <td className="border-r border-slate-700 py-2 px-1.5 text-right tabular-nums">
                          {totals.visitorPeopleCount}
                        </td>
                        <td className="border-r border-slate-700 py-2 px-2 text-right tabular-nums whitespace-nowrap">
                          {formatRupiah(totals.totalIncome)}
                        </td>
                        <td className="border-r border-slate-700 py-2 px-2 text-right text-red-800 tabular-nums whitespace-nowrap">
                          {totals.totalExpense > 0
                            ? `-${formatRupiah(totals.totalExpense)}`
                            : 'Rp 0'}
                        </td>
                        <td className="border-r border-slate-700 py-2 px-2 text-right tabular-nums whitespace-nowrap">
                          {formatSignedRupiah(totals.netBalance)}
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums whitespace-nowrap">
                          {showMonthlyList
                            ? formatSignedRupiah(totals.netBalance)
                            : visibleDays.length > 0
                              ? formatSignedRupiah(
                                  visibleDays[visibleDays.length - 1].runningBalance
                                )
                              : 'Rp 0'}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                ) : (
                  /* MODE 2: RINCI (Rincian Harian & Item Transaksi Resmi) */
                  <div className="space-y-2.5">
                    {visibleDays.map((day, dayIdx) => {
                      const prevMonthKey =
                        dayIdx > 0 ? visibleDays[dayIdx - 1].dateKey.slice(0, 7) : null
                      const currentMonthKey = day.dateKey.slice(0, 7)
                      const showMonthBanner = isMultiMonth && currentMonthKey !== prevMonthKey
                      const monthSummary = showMonthBanner
                        ? visibleDaysByMonth.find((g) => g.monthKey === currentMonthKey)
                        : null
                      const membershipTxs = day.transactions.filter(
                        (tx) => tx.category === 'Membership'
                      )
                      const posTxs = day.transactions.filter((tx) => tx.category === 'Belanja')
                      const dailyTxs = day.transactions.filter(
                        (tx) => tx.category === 'Tiket Harian' || tx.category === 'Tiket & Belanja'
                      )
                      const freeNewMembers = day.newMembers.filter((m) => m.isFree)

                      return (
                        <Fragment key={day.dateKey}>
                          {showMonthBanner ? (
                            <div
                              className={`flex flex-wrap items-center justify-between gap-2 border-y-2 border-black bg-slate-100 px-3 py-1.5 break-after-avoid ${
                                dayIdx > 0 ? 'mt-5' : ''
                              }`}
                            >
                              <div className="font-bold uppercase tracking-wider text-[10.5px] text-black">
                                {formatMonthHeading(currentMonthKey)}
                                {monthSummary ? (
                                  <span className="ml-2 font-normal normal-case text-slate-700">
                                    ({monthSummary.activeDays} hari aktif)
                                  </span>
                                ) : null}
                              </div>
                              {monthSummary ? (
                                <div className="text-[10px] tabular-nums text-black">
                                  Pendapatan: <strong>{formatRupiah(monthSummary.totalIncome)}</strong>
                                  <span className="mx-1.5 text-slate-400">|</span>
                                  Pengeluaran:{' '}
                                  <strong className="text-red-800">
                                    {monthSummary.totalExpense > 0
                                      ? `-${formatRupiah(monthSummary.totalExpense)}`
                                      : 'Rp 0'}
                                  </strong>
                                  <span className="mx-1.5 text-slate-400">|</span>
                                  Bersih: <strong>{formatSignedRupiah(monthSummary.netBalance)}</strong>
                                </div>
                              ) : null}
                            </div>
                          ) : null}
                          <div className="border border-black break-inside-avoid">
                            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-100 border-b border-black px-2.5 py-1.5">
                              <div>
                                <span className="font-bold text-[11px] text-black">
                                  {formatDayHeading(day.dateKey)}
                                </span>
                                <span className="ml-2 text-[10px] text-slate-700">
                                  {day.hasActivity
                                    ? `${day.transactionCount} transaksi · ${day.newMemberCount + day.renewCount} membership · ${day.visitorPeopleCount} pengunjung harian`
                                    : 'Tidak ada aktivitas'}
                                </span>
                              </div>
                              <div className="text-[10px] tabular-nums text-black">
                                <span>
                                  Masuk: <strong>{formatRupiah(day.totalIncome)}</strong>
                                </span>
                                <span className="mx-1.5 text-slate-400">|</span>
                                <span className="text-red-800">
                                  Keluar: <strong>{formatRupiah(day.totalExpense)}</strong>
                                </span>
                                <span className="mx-1.5 text-slate-400">|</span>
                                <span>
                                  Bersih: <strong>{formatSignedRupiah(day.netBalance)}</strong>
                                </span>
                                <span className="mx-1.5 text-slate-400">|</span>
                                <span>
                                  Saldo: <strong>{formatSignedRupiah(day.runningBalance)}</strong>
                                </span>
                              </div>
                            </div>

                            {day.hasActivity ? (
                              <div className="p-2.5 space-y-2 text-[10px]">
                                <div className="flex flex-wrap justify-between gap-2 text-[9.5px] text-slate-700 border-b border-slate-300 pb-1">
                                  <span>
                                    <strong className="text-black">Sumber:</strong> Membership{' '}
                                    {formatRupiah(day.byCategory.membership)} · Belanja Kasir{' '}
                                    {formatRupiah(day.byCategory.belanja)} · Pengunjung Harian{' '}
                                    {formatRupiah(day.byCategory.tiketHarian)}
                                    {day.manualIncomeTotal > 0
                                      ? ` · Manual ${formatRupiah(day.manualIncomeTotal)}`
                                      : ''}
                                  </span>
                                  <span>
                                    <strong className="text-black">Metode:</strong> Tunai{' '}
                                    {formatRupiah(day.byMethod.Tunai)} · QRIS{' '}
                                    {formatRupiah(day.byMethod.QRIS)} · Transfer{' '}
                                    {formatRupiah(day.byMethod.Transfer)}
                                  </span>
                                </div>

                                {membershipTxs.length > 0 || freeNewMembers.length > 0 ? (
                                  <div>
                                    <p className="font-bold uppercase text-[9.5px] text-black mb-0.5">
                                      Membership ({membershipTxs.length + freeNewMembers.length})
                                    </p>
                                    <table className="w-full text-left border-collapse">
                                      <tbody className="divide-y divide-slate-200">
                                        {membershipTxs.map((tx) => (
                                          <tr key={tx.id}>
                                            <td className="py-0.5 pr-2 text-slate-700 tabular-nums w-12">
                                              {formatTimeWib(tx.createdAt)}
                                            </td>
                                            <td className="py-0.5 pr-2 font-bold text-black">
                                              {tx.customerName || 'Member'}
                                            </td>
                                            <td className="py-0.5 pr-2 text-slate-700">
                                              {tx.items?.[0]?.name || 'Membership'} (
                                              {tx.paymentMethod})
                                              {Number(tx.discountAmount || 0) > 0
                                                ? ` · Diskon -${formatRupiah(tx.discountAmount)}`
                                                : ''}
                                            </td>
                                            <td className="py-0.5 text-right font-bold tabular-nums whitespace-nowrap">
                                              {formatRupiah(tx.totalAmount)}
                                            </td>
                                          </tr>
                                        ))}
                                        {freeNewMembers.map((m) => (
                                          <tr key={`f-${m.id}`}>
                                            <td className="py-0.5 pr-2 text-slate-700 tabular-nums w-12">
                                              {formatTimeWib(m.createdAt)}
                                            </td>
                                            <td className="py-0.5 pr-2 font-bold text-black">
                                              {m.name}
                                            </td>
                                            <td className="py-0.5 pr-2 text-slate-700">
                                              Member Free ({m.memberCode}) ·{' '}
                                              {formatDate(m.startDate)} – {formatDate(m.endDate)}
                                            </td>
                                            <td className="py-0.5 text-right font-bold tabular-nums">
                                              Rp 0
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                ) : null}

                                {posTxs.length > 0 ? (
                                  <div>
                                    <p className="font-bold uppercase text-[9.5px] text-black mb-0.5">
                                      Belanja Kasir ({posTxs.length})
                                    </p>
                                    <table className="w-full text-left border-collapse">
                                      <tbody className="divide-y divide-slate-200">
                                        {posTxs.map((tx) => (
                                          <tr key={tx.id}>
                                            <td className="py-0.5 pr-2 text-slate-700 tabular-nums w-12">
                                              {formatTimeWib(tx.createdAt)}
                                            </td>
                                            <td className="py-0.5 pr-2 font-bold text-black">
                                              {tx.customerName || 'Pelanggan Kasir'}
                                            </td>
                                            <td className="py-0.5 pr-2 text-slate-700">
                                              {(tx.items || [])
                                                .map((i) => `${i.name} x${i.qty}`)
                                                .join(', ')}{' '}
                                              ({tx.paymentMethod})
                                              {Number(tx.discountAmount || 0) > 0
                                                ? ` · Diskon -${formatRupiah(tx.discountAmount)}`
                                                : ''}
                                            </td>
                                            <td className="py-0.5 text-right font-bold tabular-nums whitespace-nowrap">
                                              {formatRupiah(tx.totalAmount)}
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                ) : null}

                                {dailyTxs.length > 0 ? (
                                  <div>
                                    <p className="font-bold uppercase text-[9.5px] text-black mb-0.5">
                                      Pengunjung Harian ({day.visitorPeopleCount} orang)
                                    </p>
                                    <table className="w-full text-left border-collapse">
                                      <tbody className="divide-y divide-slate-200">
                                        {dailyTxs.map((tx) => (
                                          <tr key={tx.id}>
                                            <td className="py-0.5 pr-2 text-slate-700 tabular-nums w-12">
                                              {formatTimeWib(tx.createdAt)}
                                            </td>
                                            <td className="py-0.5 pr-2 font-bold text-black">
                                              {tx.customerName || 'Pengunjung Harian'}
                                            </td>
                                            <td className="py-0.5 pr-2 text-slate-700">
                                              {(tx.items || [])
                                                .map((i) => `${i.name} x${i.qty}`)
                                                .join(', ')}{' '}
                                              ({tx.paymentMethod})
                                              {Number(tx.discountAmount || 0) > 0
                                                ? ` · Diskon -${formatRupiah(tx.discountAmount)}`
                                                : ''}
                                            </td>
                                            <td className="py-0.5 text-right font-bold tabular-nums whitespace-nowrap">
                                              {formatRupiah(tx.totalAmount)}
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                ) : null}

                                {day.expenses.length > 0 ? (
                                  <div>
                                    <p className="font-bold uppercase text-[9.5px] text-red-800 mb-0.5">
                                      Pengeluaran ({day.expenses.length})
                                    </p>
                                    <table className="w-full text-left border-collapse">
                                      <tbody className="divide-y divide-slate-200">
                                        {day.expenses.map((exp) => (
                                          <tr key={exp.id}>
                                            <td className="py-0.5 pr-2 font-bold text-black">
                                              {exp.title}
                                            </td>
                                            <td className="py-0.5 pr-2 text-slate-700">
                                              {exp.source} · {exp.category} ({exp.paymentMethod})
                                            </td>
                                            <td className="py-0.5 text-right font-bold text-red-800 tabular-nums whitespace-nowrap">
                                              -{formatRupiah(exp.amount)}
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                ) : null}

                                {day.manualIncomes.length > 0 ? (
                                  <div>
                                    <p className="font-bold uppercase text-[9.5px] text-black mb-0.5">
                                      Pemasukan Manual ({day.manualIncomes.length})
                                    </p>
                                    <table className="w-full text-left border-collapse">
                                      <tbody className="divide-y divide-slate-200">
                                        {day.manualIncomes.map((inc) => (
                                          <tr key={inc.id}>
                                            <td className="py-0.5 pr-2 font-bold text-black">
                                              {inc.title}
                                            </td>
                                            <td className="py-0.5 pr-2 text-slate-700">
                                              {inc.category} ({inc.paymentMethod})
                                            </td>
                                            <td className="py-0.5 text-right font-bold text-black tabular-nums whitespace-nowrap">
                                              +{formatRupiah(inc.amount)}
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                ) : null}
                              </div>
                            ) : null}
                          </div>
                        </Fragment>
                      )
                    })}
                  </div>
                )}

                {/* Kolom Pengesahan & Footer Resmi */}
                <div className="mt-6 flex justify-end break-inside-avoid">
                  <div className="w-56 text-center text-[10.5px]">
                    <p>Dicetak pada {formatDate(printJob?.printedAt || endKey)}</p>
                    <p className="mt-1">Mengetahui,</p>
                    <div className="h-14" />
                    <p className="font-bold border-t border-black pt-1">Owner Costa Gym</p>
                  </div>
                </div>
                <div className="mt-4 pt-1.5 border-t border-slate-400 text-[9px] text-slate-600 flex justify-between">
                  <span>Dokumen Resmi · Sistem Operasional Costa Gym</span>
                  <span>Periode: {resolvedPeriodText}</span>
                </div>
              </div>,
              document.body
            )
          : null}
      </section>
    </div>
  )
}
