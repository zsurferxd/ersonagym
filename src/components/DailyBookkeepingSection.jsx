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
                className="hidden font-sans text-[11px] leading-snug text-abyssal"
              >
                {/* Print Header */}
                <div className="flex items-start justify-between border-b-2 border-slate-800 pb-2.5 mb-3">
                  <div>
                    <p className="text-base font-extrabold tracking-[0.14em] uppercase">
                      COSTA GYM · PEMBUKUAN {printMode === 'detailed' ? 'RINCI' : 'RINGKAS'}
                    </p>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      Periode:{' '}
                      <span className="font-semibold text-slate-900">{resolvedPeriodText}</span> (
                      <span className="font-mono">{startKey} s/d {endKey}</span> · {visibleDays.length} hari)
                    </p>
                  </div>
                  <div className="text-right text-[10px] text-slate-600">
                    <p>Dicetak: {formatDateTime(printJob?.printedAt)}</p>
                    <p>
                      Mode: {printMode === 'detailed' ? 'Rinci per Hari & Item' : 'List Ringkas Harian'}
                    </p>
                  </div>
                </div>

                {/* Compact Executive Totals */}
                <div className="grid grid-cols-4 gap-2 mb-3">
                  <div className="rounded border border-slate-300 px-2.5 py-2">
                    <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">
                      Total Pendapatan
                    </p>
                    <p className="font-mono text-sm font-extrabold text-slate-900 tabular-nums mt-0.5">
                      {formatRupiah(totals.totalIncome)}
                    </p>
                    <p className="text-[9px] text-slate-500">
                      {totals.transactionCount} transaksi · {totals.activeDays} hari aktif
                    </p>
                  </div>
                  <div className="rounded border border-slate-300 px-2.5 py-2">
                    <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">
                      Total Pengeluaran
                    </p>
                    <p className="font-mono text-sm font-extrabold text-red-700 tabular-nums mt-0.5">
                      {formatRupiah(totals.totalExpense)}
                    </p>
                    <p className="text-[9px] text-slate-500">Buku Kas + Pengeluaran Kasir</p>
                  </div>
                  <div className="rounded border border-slate-300 px-2.5 py-2">
                    <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">
                      Saldo Bersih
                    </p>
                    <p className="font-mono text-sm font-extrabold text-slate-900 tabular-nums mt-0.5">
                      {formatSignedRupiah(totals.netBalance)}
                    </p>
                    <p className="text-[9px] text-slate-500">Total Saldo reset tiap bulan</p>
                  </div>
                  <div className="rounded border border-slate-300 px-2.5 py-2">
                    <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">
                      Aktivitas Member
                    </p>
                    <p className="font-mono text-sm font-extrabold text-slate-900 tabular-nums mt-0.5">
                      {totals.newMemberCount + totals.renewCount} Membership
                    </p>
                    <p className="text-[9px] text-slate-500">
                      {totals.visitorPeopleCount} pengunjung harian
                    </p>
                  </div>
                </div>

                {/* Split Summary: Sumber Pendapatan vs Metode Bayar */}
                <div className="grid grid-cols-2 gap-2 mb-3 text-[10px]">
                  <div className="rounded border border-slate-300 px-2.5 py-1.5">
                    <span className="font-bold uppercase text-slate-600">Sumber Pendapatan: </span>
                    <span className="font-mono">
                      Membership {formatRupiah(rangeBreakdown.membership)} · Kasir{' '}
                      {formatRupiah(rangeBreakdown.belanja)} · Pengunjung Harian{' '}
                      {formatRupiah(rangeBreakdown.tiketHarian)}
                      {rangeBreakdown.manualIncome > 0
                        ? ` · Manual ${formatRupiah(rangeBreakdown.manualIncome)}`
                        : ''}
                    </span>
                  </div>
                  <div className="rounded border border-slate-300 px-2.5 py-1.5">
                    <span className="font-bold uppercase text-slate-600">Metode Pembayaran: </span>
                    <span className="font-mono">
                      Tunai {formatRupiah(rangeBreakdown.tunai)} · QRIS{' '}
                      {formatRupiah(rangeBreakdown.qris)} · Transfer{' '}
                      {formatRupiah(rangeBreakdown.transfer)}
                    </span>
                  </div>
                </div>

                {printMode === 'summary' ? (
                  /* MODE 1: RINGKAS (Compact Monthly or Daily List Table with Running Total Saldo) */
                  <table className="w-full text-left border-collapse text-[9.5px]">
                    <thead>
                      <tr className="border-y border-slate-700 bg-slate-100 uppercase text-[8px] text-slate-700">
                        <th className="py-1.5 px-1.5">{showMonthlyList ? 'Bulan' : 'Tanggal'}</th>
                        <th className="py-1.5 px-1 text-right whitespace-nowrap">Transaksi</th>
                        <th className="py-1.5 px-1 text-right whitespace-nowrap">Membership</th>
                        <th className="py-1.5 px-1 text-right whitespace-nowrap">Pengunjung Harian</th>
                        <th className="py-1.5 px-1.5 text-right whitespace-nowrap">Pendapatan</th>
                        <th className="py-1.5 px-1.5 text-right whitespace-nowrap">Pengeluaran</th>
                        <th className="py-1.5 px-1.5 text-right whitespace-nowrap">Bersih</th>
                        <th className="py-1.5 px-1.5 text-right whitespace-nowrap">Total Saldo</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {showMonthlyList
                        ? visibleMonths.map((month) => (
                            <tr key={month.monthKey} className="break-inside-avoid">
                              <td className="py-1.5 px-1.5 font-semibold whitespace-nowrap">
                                {formatMonthHeading(month.monthKey)}
                              </td>
                              <td className="py-1.5 px-1 text-right font-mono tabular-nums">
                                {month.transactionCount}
                              </td>
                              <td className="py-1.5 px-1 text-right font-mono tabular-nums">
                                {month.membershipCount}
                              </td>
                              <td className="py-1.5 px-1 text-right font-mono tabular-nums">
                                {month.visitorPeopleCount}
                              </td>
                              <td className="py-1.5 px-1.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                                {formatRupiah(month.totalIncome)}
                              </td>
                              <td className="py-1.5 px-1.5 text-right font-mono text-red-700 tabular-nums whitespace-nowrap">
                                {month.totalExpense > 0 ? `-${formatRupiah(month.totalExpense)}` : 'Rp 0'}
                              </td>
                              <td className="py-1.5 px-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                                {formatSignedRupiah(month.netBalance)}
                              </td>
                              <td className="py-1.5 px-1.5 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                                {formatSignedRupiah(month.runningYearBalance)}
                              </td>
                            </tr>
                          ))
                        : isMultiMonth
                          ? visibleDaysByMonth.map((group, groupIdx) => (
                              <Fragment key={group.monthKey}>
                                {groupIdx > 0 ? (
                                  <tr className="border-0">
                                    <td colSpan={8} className="h-3 border-0 bg-white p-0" />
                                  </tr>
                                ) : null}
                                <tr className="border-y border-slate-500 bg-slate-100 break-after-avoid">
                                  <td colSpan={4} className="py-1.5 px-1.5 font-extrabold uppercase tracking-wider text-[9px] text-slate-800">
                                    {formatMonthHeading(group.monthKey)}
                                    <span className="ml-1.5 font-normal normal-case text-slate-500">
                                      ({group.activeDays} hari aktif)
                                    </span>
                                  </td>
                                  <td className="py-1.5 px-1.5 text-right font-mono font-bold tabular-nums whitespace-nowrap text-slate-900">
                                    {formatRupiah(group.totalIncome)}
                                  </td>
                                  <td className="py-1.5 px-1.5 text-right font-mono font-bold tabular-nums whitespace-nowrap text-red-700">
                                    {group.totalExpense > 0 ? `-${formatRupiah(group.totalExpense)}` : 'Rp 0'}
                                  </td>
                                  <td className="py-1.5 px-1.5 text-right font-mono font-bold tabular-nums whitespace-nowrap text-slate-900">
                                    {formatSignedRupiah(group.netBalance)}
                                  </td>
                                  <td className="py-1.5 px-1.5 text-right font-mono text-[8.5px] text-slate-500 whitespace-nowrap">
                                    Reset bulanan
                                  </td>
                                </tr>
                                {group.days.map((day) => (
                                  <tr key={day.dateKey} className="break-inside-avoid">
                                    <td className="py-1.5 px-1.5 font-semibold whitespace-nowrap">
                                      {formatDayHeading(day.dateKey)}
                                    </td>
                                    <td className="py-1.5 px-1 text-right font-mono tabular-nums">
                                      {day.transactionCount}
                                    </td>
                                    <td className="py-1.5 px-1 text-right font-mono tabular-nums">
                                      {day.newMemberCount + day.renewCount}
                                    </td>
                                    <td className="py-1.5 px-1 text-right font-mono tabular-nums">
                                      {day.visitorPeopleCount}
                                    </td>
                                    <td className="py-1.5 px-1.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                                      {formatRupiah(day.totalIncome)}
                                    </td>
                                    <td className="py-1.5 px-1.5 text-right font-mono text-red-700 tabular-nums whitespace-nowrap">
                                      {day.totalExpense > 0 ? `-${formatRupiah(day.totalExpense)}` : 'Rp 0'}
                                    </td>
                                    <td className="py-1.5 px-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                                      {formatSignedRupiah(day.netBalance)}
                                    </td>
                                    <td className="py-1.5 px-1.5 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                                      {formatSignedRupiah(day.runningBalance)}
                                    </td>
                                  </tr>
                                ))}
                              </Fragment>
                            ))
                          : visibleDays.map((day) => (
                            <tr key={day.dateKey} className="break-inside-avoid">
                              <td className="py-1.5 px-1.5 font-semibold whitespace-nowrap">
                                {formatDayHeading(day.dateKey)}
                              </td>
                              <td className="py-1.5 px-1 text-right font-mono tabular-nums">
                                {day.transactionCount}
                              </td>
                              <td className="py-1.5 px-1 text-right font-mono tabular-nums">
                                {day.newMemberCount + day.renewCount}
                              </td>
                              <td className="py-1.5 px-1 text-right font-mono tabular-nums">
                                {day.visitorPeopleCount}
                              </td>
                              <td className="py-1.5 px-1.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                                {formatRupiah(day.totalIncome)}
                              </td>
                              <td className="py-1.5 px-1.5 text-right font-mono text-red-700 tabular-nums whitespace-nowrap">
                                {day.totalExpense > 0 ? `-${formatRupiah(day.totalExpense)}` : 'Rp 0'}
                              </td>
                              <td className="py-1.5 px-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                                {formatSignedRupiah(day.netBalance)}
                              </td>
                              <td className="py-1.5 px-1.5 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                                {formatSignedRupiah(day.runningBalance)}
                              </td>
                            </tr>
                          ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-slate-800 bg-slate-100 font-bold">
                        <td className="py-1.5 px-1.5">TOTAL</td>
                        <td className="py-1.5 px-1 text-right font-mono">{totals.transactionCount}</td>
                        <td className="py-1.5 px-1 text-right font-mono">
                          {totals.newMemberCount + totals.renewCount}
                        </td>
                        <td className="py-1.5 px-1 text-right font-mono">{totals.visitorPeopleCount}</td>
                        <td className="py-1.5 px-1.5 text-right font-mono whitespace-nowrap">
                          {formatRupiah(totals.totalIncome)}
                        </td>
                        <td className="py-1.5 px-1.5 text-right font-mono text-red-700 whitespace-nowrap">
                          {totals.totalExpense > 0 ? `-${formatRupiah(totals.totalExpense)}` : 'Rp 0'}
                        </td>
                        <td className="py-1.5 px-1.5 text-right font-mono whitespace-nowrap">
                          {formatSignedRupiah(totals.netBalance)}
                        </td>
                        <td className="py-1.5 px-1.5 text-right font-mono whitespace-nowrap">
                          {showMonthlyList
                            ? formatSignedRupiah(totals.netBalance)
                            : visibleDays.length > 0
                              ? formatSignedRupiah(visibleDays[visibleDays.length - 1].runningBalance)
                              : 'Rp 0'}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                ) : (
                  /* MODE 2: RINCI (Compact Per-Day Breakdown with Item Details & Running Total Saldo) */
                  <div className="space-y-2.5">
                    {visibleDays.map((day, dayIdx) => {
                      const prevMonthKey = dayIdx > 0 ? visibleDays[dayIdx - 1].dateKey.slice(0, 7) : null
                      const currentMonthKey = day.dateKey.slice(0, 7)
                      const showMonthBanner = isMultiMonth && currentMonthKey !== prevMonthKey
                      const monthSummary = showMonthBanner
                        ? visibleDaysByMonth.find((g) => g.monthKey === currentMonthKey)
                        : null
                      const membershipTxs = day.transactions.filter((tx) => tx.category === 'Membership')
                      const posTxs = day.transactions.filter((tx) => tx.category === 'Belanja')
                      const dailyTxs = day.transactions.filter((tx) => tx.category === 'Tiket Harian')
                      const freeNewMembers = day.newMembers.filter((m) => m.isFree)

                      return (
                        <Fragment key={day.dateKey}>
                          {showMonthBanner ? (
                            <div
                              className={`flex flex-wrap items-center justify-between gap-2 rounded border-l-4 border-slate-800 bg-slate-100 px-3 py-1.5 break-after-avoid ${
                                dayIdx > 0 ? 'mt-5' : ''
                              }`}
                            >
                              <div className="font-extrabold uppercase tracking-wider text-[10px] text-slate-900">
                                {formatMonthHeading(currentMonthKey)}
                                {monthSummary ? (
                                  <span className="ml-2 font-normal normal-case text-slate-600">
                                    ({monthSummary.activeDays} hari aktif)
                                  </span>
                                ) : null}
                              </div>
                              {monthSummary ? (
                                <div className="font-mono text-[9.5px] tabular-nums text-slate-700">
                                  Masuk: <strong>{formatRupiah(monthSummary.totalIncome)}</strong>
                                  <span className="mx-1.5 text-slate-400">|</span>
                                  Keluar:{' '}
                                  <strong className="text-red-700">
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
                          <div
                            className="rounded border border-slate-300 overflow-hidden break-inside-avoid"
                          >
                          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-100 border-b border-slate-300 px-2.5 py-1.5">
                            <div>
                              <span className="font-bold text-[11px]">
                                {formatDayHeading(day.dateKey)}
                              </span>
                              <span className="ml-2 text-[10px] text-slate-600">
                                {day.hasActivity
                                  ? `${day.transactionCount} transaksi · ${day.newMemberCount + day.renewCount} membership · ${day.visitorPeopleCount} pengunjung harian`
                                  : 'Tidak ada aktivitas'}
                              </span>
                            </div>
                            <div className="font-mono text-[9.5px] tabular-nums">
                              <span>Masuk: <strong>{formatRupiah(day.totalIncome)}</strong></span>
                              <span className="mx-1 text-slate-400">|</span>
                              <span className="text-red-700">
                                Keluar: <strong>{formatRupiah(day.totalExpense)}</strong>
                              </span>
                              <span className="mx-1 text-slate-400">|</span>
                              <span>
                                Bersih: <strong>{formatSignedRupiah(day.netBalance)}</strong>
                              </span>
                              <span className="mx-1 text-slate-400">|</span>
                              <span>
                                Saldo: <strong>{formatSignedRupiah(day.runningBalance)}</strong>
                              </span>
                            </div>
                          </div>

                          {day.hasActivity ? (
                            <div className="p-2 space-y-1.5 text-[10px]">
                              <div className="flex flex-wrap justify-between gap-2 text-[9px] text-slate-600 border-b border-slate-200 pb-1">
                                <span>
                                  <strong>Sumber:</strong> Membership {formatRupiah(day.byCategory.membership)} · Kasir{' '}
                                  {formatRupiah(day.byCategory.belanja)} · Pengunjung Harian{' '}
                                  {formatRupiah(day.byCategory.tiketHarian)}
                                  {day.manualIncomeTotal > 0
                                    ? ` · Manual ${formatRupiah(day.manualIncomeTotal)}`
                                    : ''}
                                </span>
                                <span>
                                  <strong>Bayar:</strong> Tunai {formatRupiah(day.byMethod.Tunai)} · QRIS{' '}
                                  {formatRupiah(day.byMethod.QRIS)} · Transfer{' '}
                                  {formatRupiah(day.byMethod.Transfer)}
                                </span>
                              </div>

                              {membershipTxs.length > 0 || freeNewMembers.length > 0 ? (
                                <div>
                                  <p className="font-bold uppercase text-[9px] text-slate-700 mb-0.5">
                                    Membership ({membershipTxs.length + freeNewMembers.length})
                                  </p>
                                  <table className="w-full text-left border-collapse">
                                    <tbody className="divide-y divide-slate-100">
                                      {membershipTxs.map((tx) => (
                                        <tr key={tx.id}>
                                          <td className="py-0.5 pr-2 font-mono text-slate-500 w-11">
                                            {formatTimeWib(tx.createdAt)}
                                          </td>
                                          <td className="py-0.5 pr-2 font-semibold">
                                            {tx.customerName || 'Member'}
                                          </td>
                                          <td className="py-0.5 pr-2 text-slate-600">
                                            {tx.items?.[0]?.name || 'Membership'} ({tx.paymentMethod})
                                            {Number(tx.discountAmount || 0) > 0
                                              ? ` · Diskon -${formatRupiah(tx.discountAmount)}`
                                              : ''}
                                          </td>
                                          <td className="py-0.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                                            {formatRupiah(tx.totalAmount)}
                                          </td>
                                        </tr>
                                      ))}
                                      {freeNewMembers.map((m) => (
                                        <tr key={`f-${m.id}`}>
                                          <td className="py-0.5 pr-2 font-mono text-slate-500 w-11">
                                            {formatTimeWib(m.createdAt)}
                                          </td>
                                          <td className="py-0.5 pr-2 font-semibold">{m.name}</td>
                                          <td className="py-0.5 pr-2 text-slate-600">
                                            Member Free ({m.memberCode}) · {formatDate(m.startDate)} – {formatDate(m.endDate)}
                                          </td>
                                          <td className="py-0.5 text-right font-mono font-semibold">Rp0</td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              ) : null}

                              {posTxs.length > 0 ? (
                                <div>
                                  <p className="font-bold uppercase text-[9px] text-slate-700 mb-0.5">
                                    Belanja Kasir ({posTxs.length})
                                  </p>
                                  <table className="w-full text-left border-collapse">
                                    <tbody className="divide-y divide-slate-100">
                                      {posTxs.map((tx) => (
                                        <tr key={tx.id}>
                                          <td className="py-0.5 pr-2 font-mono text-slate-500 w-11">
                                            {formatTimeWib(tx.createdAt)}
                                          </td>
                                          <td className="py-0.5 pr-2 font-semibold">
                                            {tx.customerName || 'Pelanggan Kasir'}
                                          </td>
                                          <td className="py-0.5 pr-2 text-slate-600">
                                            {(tx.items || []).map((i) => `${i.name} x${i.qty}`).join(', ')} ({tx.paymentMethod})
                                            {Number(tx.discountAmount || 0) > 0
                                              ? ` · Diskon -${formatRupiah(tx.discountAmount)}`
                                              : ''}
                                          </td>
                                          <td className="py-0.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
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
                                  <p className="font-bold uppercase text-[9px] text-slate-700 mb-0.5">
                                    Pengunjung Harian ({day.visitorPeopleCount} org)
                                  </p>
                                  <table className="w-full text-left border-collapse">
                                    <tbody className="divide-y divide-slate-100">
                                      {dailyTxs.map((tx) => (
                                        <tr key={tx.id}>
                                          <td className="py-0.5 pr-2 font-mono text-slate-500 w-11">
                                            {formatTimeWib(tx.createdAt)}
                                          </td>
                                          <td className="py-0.5 pr-2 font-semibold">
                                            {tx.customerName || 'Pengunjung Harian'}
                                          </td>
                                          <td className="py-0.5 pr-2 text-slate-600">
                                            {(tx.items || []).map((i) => `${i.name} x${i.qty}`).join(', ')} ({tx.paymentMethod})
                                            {Number(tx.discountAmount || 0) > 0
                                              ? ` · Diskon -${formatRupiah(tx.discountAmount)}`
                                              : ''}
                                          </td>
                                          <td className="py-0.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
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
                                  <p className="font-bold uppercase text-[9px] text-red-700 mb-0.5">
                                    Pengeluaran ({day.expenses.length})
                                  </p>
                                  <table className="w-full text-left border-collapse">
                                    <tbody className="divide-y divide-slate-100">
                                      {day.expenses.map((exp) => (
                                        <tr key={exp.id}>
                                          <td className="py-0.5 pr-2 font-semibold">{exp.title}</td>
                                          <td className="py-0.5 pr-2 text-slate-600">
                                            {exp.source} · {exp.category} ({exp.paymentMethod})
                                          </td>
                                          <td className="py-0.5 text-right font-mono font-semibold text-red-700 tabular-nums whitespace-nowrap">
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
                                  <p className="font-bold uppercase text-[9px] text-emerald-700 mb-0.5">
                                    Pemasukan Manual ({day.manualIncomes.length})
                                  </p>
                                  <table className="w-full text-left border-collapse">
                                    <tbody className="divide-y divide-slate-100">
                                      {day.manualIncomes.map((inc) => (
                                        <tr key={inc.id}>
                                          <td className="py-0.5 pr-2 font-semibold">{inc.title}</td>
                                          <td className="py-0.5 pr-2 text-slate-600">
                                            {inc.category} ({inc.paymentMethod})
                                          </td>
                                          <td className="py-0.5 text-right font-mono font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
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
              </div>,
              document.body
            )
          : null}
      </section>
    </div>
  )
}
