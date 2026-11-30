import { useEffect, useMemo, useState } from 'react'
import {
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Footprints,
  Plus,
} from 'lucide-react'
import { formatDate, formatRupiah, formatTime, getLocalDateKey } from '../utils/formatters'
import { t } from '../utils/i18n'

const RANGE_PRESETS = [
  { id: 'month', labelKey: 'monthThis' },
  { id: 'today', labelKey: 'today' },
  { id: 'week', labelKey: 'last7Days' },
  { id: 'custom', labelKey: 'customRange' },
]

export default function OwnerDashboard({
  lang = 'id',
  range,
  onChangeRange,
  revenue,
  series,
  ledgerEntries,
  transactionsInRange = [],
  onAddLedgerEntry,
  visitorCount,
  activeShift,
  shiftSummary,
  pricing,
  onUpdatePricing,
  onNavigate,
}) {
  const [walkinInput, setWalkinInput] = useState(String(pricing.walkinPrice))
  const [memberInput, setMemberInput] = useState(String(pricing.memberMonthlyPrice))
  const [pricingSaved, setPricingSaved] = useState(false)
  const [expandedGroups, setExpandedGroups] = useState({})

  const toggleGroup = (key) => {
    setExpandedGroups((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const categoryGroups = useMemo(() => {
    const defs = [
      { id: 'Tiket Harian', label: t(lang, 'dailyTicket') },
      { id: 'Membership', label: t(lang, 'membership') },
      { id: 'Belanja', label: t(lang, 'shop') },
    ]
    return defs.map((def) => {
      const items = transactionsInRange.filter((tx) => tx.category === def.id)
      const total = items.reduce((sum, tx) => sum + tx.totalAmount, 0)
      return { ...def, items, total }
    })
  }, [transactionsInRange, lang])

  // Manual income / expense form
  const [ledgerType, setLedgerType] = useState('expense')
  const [ledgerTitle, setLedgerTitle] = useState('')
  const [ledgerCategory, setLedgerCategory] = useState('Operasional')
  const [ledgerAmount, setLedgerAmount] = useState('')
  const [ledgerDate, setLedgerDate] = useState(() => getLocalDateKey(new Date().toISOString()))
  const [ledgerNotes, setLedgerNotes] = useState('')

  useEffect(() => {
    setWalkinInput(String(pricing.walkinPrice))
    setMemberInput(String(pricing.memberMonthlyPrice))
  }, [pricing.walkinPrice, pricing.memberMonthlyPrice])

  const handlePricingSubmit = (e) => {
    e.preventDefault()
    onUpdatePricing({
      walkinPrice: Number(walkinInput) || 0,
      memberMonthlyPrice: Number(memberInput) || 0,
    })
    setPricingSaved(true)
    setTimeout(() => setPricingSaved(false), 2500)
  }

  const handleLedgerSubmit = (e) => {
    e.preventDefault()
    if (!ledgerTitle.trim() || !ledgerAmount) return
    onAddLedgerEntry({
      type: ledgerType,
      title: ledgerTitle,
      category: ledgerCategory,
      amount: Number(ledgerAmount) || 0,
      date: ledgerDate,
      notes: ledgerNotes,
    })
    setLedgerTitle('')
    setLedgerAmount('')
    setLedgerNotes('')
  }

  const maxBarRevenue = Math.max(...series.map((d) => d.total), 1)
  const totalSeries = series.reduce((sum, d) => sum + d.total, 0)

  const applyPreset = (presetId) => {
    const now = new Date()
    const todayKey = getLocalDateKey(now.toISOString())

    if (presetId === 'today') {
      onChangeRange({ preset: 'today', startDate: todayKey, endDate: todayKey })
      return
    }
    if (presetId === 'week') {
      const d = new Date(now)
      d.setDate(d.getDate() - 6)
      onChangeRange({
        preset: 'week',
        startDate: getLocalDateKey(d.toISOString()),
        endDate: todayKey,
      })
      return
    }
    if (presetId === 'month') {
      const firstDay = new Date(now.getFullYear(), now.getMonth(), 1)
      onChangeRange({
        preset: 'month',
        startDate: getLocalDateKey(firstDay.toISOString()),
        endDate: todayKey,
      })
      return
    }
    onChangeRange({ ...range, preset: 'custom' })
  }

  const periodLabel =
    range.preset === 'month'
      ? t(lang, 'monthThis')
      : range.preset === 'today'
        ? t(lang, 'today')
        : range.preset === 'week'
          ? t(lang, 'last7Days')
          : `${formatDate(range.startDate)} - ${formatDate(range.endDate)}`

  return (
    <div className="space-y-6">
      {/* Filter Rentang Waktu */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#E4E4E7] bg-white p-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Rentang waktu">
          {RANGE_PRESETS.map((p) => {
            const active = range.preset === p.id
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p.id)}
                className={`inline-flex min-h-[44px] items-center rounded-lg border px-3.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'border-[#121512] bg-[#121512] text-white'
                    : 'border-[#E4E4E7] bg-white text-[#52525B] hover:bg-[#F4F4F5] hover:text-[#121512]'
                }`}
              >
                {t(lang, p.labelKey)}
              </button>
            )
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Calendar className="h-4 w-4 text-[#52525B]" aria-hidden="true" />
          <input
            type="date"
            aria-label="Tanggal mulai"
            value={range.startDate}
            max={range.endDate}
            onChange={(e) =>
              onChangeRange({
                preset: 'custom',
                startDate: e.target.value,
                endDate: range.endDate,
              })
            }
            className="min-h-[44px] rounded-lg border border-[#E4E4E7] bg-[#FBFBFA] px-3 text-xs font-medium text-[#121512] tabular-nums"
          />
          <span className="text-xs text-[#52525B]">{t(lang, 'to')}</span>
          <input
            type="date"
            aria-label="Tanggal akhir"
            value={range.endDate}
            min={range.startDate}
            onChange={(e) =>
              onChangeRange({
                preset: 'custom',
                startDate: range.startDate,
                endDate: e.target.value,
              })
            }
            className="min-h-[44px] rounded-lg border border-[#E4E4E7] bg-[#FBFBFA] px-3 text-xs font-medium text-[#121512] tabular-nums"
          />
        </div>
      </div>

      {/* Ringkasan Omzet Aktual & Pengeluaran */}
      <section className="grid gap-4 lg:grid-cols-12">
        <div className="min-w-0 rounded-xl border border-[#E4E4E7] bg-white p-5 lg:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-[#52525B]">
                {t(lang, 'revenue')} ({periodLabel})
              </p>
              <p className="mt-1 text-2xl font-bold tracking-tight text-[#121512] tabular-nums sm:text-3xl">
                {formatRupiah(revenue.total)}
              </p>
            </div>
            <div className="flex flex-wrap gap-3 text-right">
              <div>
                <p className="text-[11px] font-medium text-[#52525B]">{t(lang, 'expense')}</p>
                <p className="text-sm font-bold text-red-800 tabular-nums">
                  -{formatRupiah(revenue.expense)}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium text-[#52525B]">{t(lang, 'netBalance')}</p>
                <p className="text-sm font-bold text-[#A84805] tabular-nums">
                  {formatRupiah(revenue.netProfit)}
                </p>
              </div>
            </div>
          </div>

          <div className="mt-5 grid gap-3 border-t border-[#E4E4E7] pt-4 sm:grid-cols-4">
            <div className="rounded-lg border border-[#E4E4E7] bg-[#FBFBFA] p-3">
              <p className="text-xs font-medium text-[#52525B]">{t(lang, 'dailyTicket')}</p>
              <p className="mt-1 text-sm font-bold text-[#121512] tabular-nums">
                {formatRupiah(revenue.tiketHarian)}
              </p>
            </div>
            <div className="rounded-lg border border-[#E4E4E7] bg-[#FBFBFA] p-3">
              <p className="text-xs font-medium text-[#52525B]">{t(lang, 'membership')}</p>
              <p className="mt-1 text-sm font-bold text-[#121512] tabular-nums">
                {formatRupiah(revenue.membership)}
              </p>
            </div>
            <div className="rounded-lg border border-[#E4E4E7] bg-[#FBFBFA] p-3">
              <p className="text-xs font-medium text-[#52525B]">{t(lang, 'shop')}</p>
              <p className="mt-1 text-sm font-bold text-[#121512] tabular-nums">
                {formatRupiah(revenue.belanja)}
              </p>
            </div>
            <div className="rounded-lg border border-[#E4E4E7] bg-[#FBFBFA] p-3">
              <p className="text-xs font-medium text-[#52525B]">{t(lang, 'manualIncome')}</p>
              <p className="mt-1 text-sm font-bold text-[#121512] tabular-nums">
                {formatRupiah(revenue.manualIncome)}
              </p>
            </div>
          </div>
        </div>

        <div className="min-w-0 flex flex-col justify-between rounded-xl border border-[#E4E4E7] bg-white p-5 lg:col-span-5">
          <div className="flex items-center justify-between rounded-lg border border-[#E4E4E7] bg-[#FBFBFA] p-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-medium text-[#52525B]">
                <Footprints className="h-4 w-4 text-[#A84805]" aria-hidden="true" />
                <span>
                  {t(lang, 'dailyVisitors')} ({periodLabel})
                </span>
              </div>
              <p className="mt-1.5 text-2xl font-bold text-[#121512] tabular-nums">
                {visitorCount} {t(lang, 'people')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('visitors')}
              className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-[#E4E4E7] bg-white px-3 text-xs font-semibold text-[#121512] hover:bg-[#F4F4F5]"
            >
              <span>{t(lang, 'record')}</span>
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#E4E4E7] pt-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-medium text-[#52525B]">
                <Clock className="h-4 w-4 text-[#121512]" aria-hidden="true" />
                <span>{t(lang, 'cashierShift')}</span>
              </div>
              {activeShift ? (
                <p className="mt-1 truncate text-sm font-semibold text-[#121512]">
                  {activeShift.cashierName} | {activeShift.timeRange} | {t(lang, 'drawer')}{' '}
                  <span className="tabular-nums">
                    {formatRupiah(shiftSummary?.expectedCash || activeShift.openingCash)}
                  </span>
                </p>
              ) : (
                <p className="mt-1 text-sm font-semibold text-[#A84805]">
                  {t(lang, 'noActiveShift')}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onNavigate('shift')}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-3.5 text-xs font-semibold text-[#121512] hover:bg-[#F4F4F5]"
            >
              <span>{t(lang, 'manageShift')}</span>
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      {/* Grafik Pendapatan + Catat Pengeluaran / Pemasukan Manual */}
      <section className="grid gap-4 lg:grid-cols-12">
        <div className="min-w-0 rounded-xl border border-[#E4E4E7] bg-white p-5 lg:col-span-7">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold text-[#121512]">
              {t(lang, 'revenueChart')} ({periodLabel})
            </h2>
            <p className="text-sm font-bold text-[#121512] tabular-nums">
              {formatRupiah(totalSeries)}
            </p>
          </div>

          <div
            className="mt-6 flex h-52 items-end gap-2 sm:gap-3"
            role="img"
            aria-label={`Grafik pendapatan ${periodLabel}`}
          >
            {series.map((bar, idx) => {
              const heightPct = Math.max(6, Math.round((bar.total / maxBarRevenue) * 100))
              const isLatest = idx === series.length - 1
              return (
                <div key={bar.key} className="flex min-w-0 flex-1 flex-col items-center gap-2">
                  <span className="truncate text-[11px] font-medium text-[#52525B] tabular-nums">
                    {bar.total > 0 ? `${Math.round(bar.total / 1000)}rb` : '0'}
                  </span>
                  <div className="flex h-36 w-full items-end">
                    <div
                      title={`${bar.tooltip}: ${formatRupiah(bar.total)}`}
                      style={{ height: `${heightPct}%` }}
                      className={`w-full rounded-t-md transition-all ${
                        isLatest ? 'bg-[#A84805]' : 'bg-[#121512]/80 hover:bg-[#121512]'
                      }`}
                    />
                  </div>
                  <span
                    className={`truncate text-center text-[11px] ${
                      isLatest ? 'font-bold text-[#A84805]' : 'font-medium text-[#52525B]'
                    }`}
                  >
                    {bar.label}
                  </span>
                </div>
              )
            })}
          </div>
        </div>

        {/* Form Pencatatan */}
        <div className="min-w-0 rounded-xl border border-[#E4E4E7] bg-white p-5 lg:col-span-5">
          <h2 className="text-base font-semibold text-[#121512]">
            {t(lang, 'ledgerEntryTitle')}
          </h2>

          <form onSubmit={handleLedgerSubmit} className="mt-4 space-y-3">
            <div className="grid grid-cols-2 gap-2 rounded-lg border border-[#E4E4E7] bg-[#F4F4F5] p-1">
              <button
                type="button"
                onClick={() => {
                  setLedgerType('expense')
                  setLedgerCategory('Operasional')
                }}
                className={`min-h-[44px] rounded-md text-xs font-semibold transition-colors ${
                  ledgerType === 'expense'
                    ? 'bg-[#121512] text-white'
                    : 'text-[#52525B] hover:text-[#121512]'
                }`}
              >
                {t(lang, 'expense')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setLedgerType('income')
                  setLedgerCategory('Lainnya')
                }}
                className={`min-h-[44px] rounded-md text-xs font-semibold transition-colors ${
                  ledgerType === 'income'
                    ? 'bg-[#A84805] text-white'
                    : 'text-[#52525B] hover:text-[#121512]'
                }`}
              >
                {t(lang, 'manualIncome')}
              </button>
            </div>

            <div>
              <label htmlFor="ledger-title" className="mb-1 block text-xs font-medium text-[#52525B]">
                {t(lang, 'description')}
              </label>
              <input
                id="ledger-title"
                type="text"
                required
                value={ledgerTitle}
                onChange={(e) => setLedgerTitle(e.target.value)}
                placeholder={
                  ledgerType === 'expense'
                    ? lang === 'en'
                      ? 'e.g. Water, electricity'
                      : 'Mis. Beli air galon, listrik'
                    : lang === 'en'
                      ? 'e.g. Room rental, sponsor'
                      : 'Mis. Sewa ruangan, sponsor'
                }
                className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] px-3 text-sm text-[#121512]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="ledger-amount" className="mb-1 block text-xs font-medium text-[#52525B]">
                  {t(lang, 'amountRp')}
                </label>
                <input
                  id="ledger-amount"
                  type="number"
                  min={0}
                  step={1}
                  required
                  value={ledgerAmount}
                  onChange={(e) => setLedgerAmount(e.target.value)}
                  placeholder="12500"
                  className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] px-3 text-sm font-semibold text-[#121512] tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="ledger-date" className="mb-1 block text-xs font-medium text-[#52525B]">
                  {t(lang, 'date')}
                </label>
                <input
                  id="ledger-date"
                  type="date"
                  required
                  value={ledgerDate}
                  onChange={(e) => setLedgerDate(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] bg-white px-3 text-xs font-medium text-[#121512] tabular-nums"
                />
              </div>
            </div>

            <button
              type="submit"
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#A84805] px-4 text-sm font-semibold text-white hover:bg-[#8C3B03]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>
                {ledgerType === 'expense' ? t(lang, 'saveExpense') : t(lang, 'saveIncome')}
              </span>
            </button>
          </form>
        </div>
      </section>

      {/* Pengeluaran dan Pemasukan */}
      <section className="rounded-xl border border-[#E4E4E7] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-[#121512]">
            {t(lang, 'ledgerSectionTitle')}
          </h2>
          <span className="text-xs font-medium text-[#52525B]">{periodLabel}</span>
        </div>

        {/* 3 Kategori Utama (Expandable / Collapsible) */}
        <div className="mt-4 divide-y divide-[#E4E4E7] rounded-xl border border-[#E4E4E7]">
          {categoryGroups.map((group) => {
            const isOpen = Boolean(expandedGroups[group.id])
            return (
              <div key={group.id}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => toggleGroup(group.id)}
                  className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[#FBFBFA]"
                >
                  <div className="flex items-center gap-2.5">
                    {isOpen ? (
                      <ChevronDown className="h-4 w-4 text-[#A84805]" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-[#52525B]" aria-hidden="true" />
                    )}
                    <div>
                      <p className="text-sm font-semibold text-[#121512]">{group.label}</p>
                      <p className="text-xs text-[#52525B] tabular-nums">
                        {group.items.length} {t(lang, 'transactions')}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="hidden items-center gap-1 rounded-md border border-[#E4E4E7] bg-white px-2 py-0.5 text-[11px] font-medium text-[#121512] sm:inline-flex">
                      <ArrowDownLeft className="h-3 w-3 text-[#15803D]" aria-hidden="true" />
                      {t(lang, 'income')}
                    </span>
                    <span className="text-sm font-bold text-[#121512] tabular-nums">
                      +{formatRupiah(group.total)}
                    </span>
                  </div>
                </button>

                {isOpen && (
                  <div className="border-t border-[#E4E4E7] bg-[#FBFBFA] px-4 py-3">
                    {group.items.length === 0 ? (
                      <p className="text-xs text-[#52525B]">{t(lang, 'noTxInCategory')}</p>
                    ) : (
                      <ul className="divide-y divide-[#E4E4E7]">
                        {group.items.map((tx) => (
                          <li
                            key={tx.id}
                            className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold text-[#121512]">
                                {tx.customerName}
                              </p>
                              <p className="text-[#52525B] tabular-nums">
                                {formatDate(tx.createdAt)} {formatTime(tx.createdAt)} |{' '}
                                {tx.paymentMethod} |{' '}
                                {tx.items.map((i) => `${i.name} (${i.qty}x)`).join(', ')}
                              </p>
                            </div>
                            <span className="shrink-0 font-semibold text-[#121512] tabular-nums">
                              +{formatRupiah(tx.totalAmount)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>

        {/* Catatan Manual (Pengeluaran & Pemasukan Manual) */}
        {ledgerEntries.length > 0 && (
          <>
            <div className="mt-4 divide-y divide-[#E4E4E7] rounded-lg border border-[#E4E4E7] md:hidden">
              {ledgerEntries.map((entry) => (
                <div key={entry.id} className="space-y-1.5 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-[#52525B] tabular-nums">
                      {formatDate(entry.createdAt)}
                    </span>
                    {entry.type === 'income' ? (
                      <span className="inline-flex items-center gap-1 rounded-md border border-[#E4E4E7] bg-white px-2 py-0.5 text-[11px] font-medium text-[#121512]">
                        <ArrowDownLeft className="h-3 w-3 text-[#15803D]" aria-hidden="true" />
                        {t(lang, 'income')}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50/70 px-2 py-0.5 text-[11px] font-medium text-red-800">
                        <ArrowUpRight className="h-3 w-3 text-[#B91C1C]" aria-hidden="true" />
                        {t(lang, 'expense')}
                      </span>
                    )}
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-sm font-semibold text-[#121512]">{entry.title}</p>
                    <p
                      className={`shrink-0 text-sm font-bold tabular-nums ${
                        entry.type === 'income' ? 'text-[#121512]' : 'text-red-800'
                      }`}
                    >
                      {entry.type === 'income' ? '+' : '-'}
                      {formatRupiah(entry.amount)}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-4 hidden overflow-x-auto md:block">
              <table className="w-full min-w-[540px] text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E4E4E7] text-xs font-semibold text-[#52525B]">
                    <th className="py-2.5 pr-4">{t(lang, 'date')}</th>
                    <th className="py-2.5 pr-4">{t(lang, 'type')}</th>
                    <th className="py-2.5 pr-4">{t(lang, 'description')}</th>
                    <th className="py-2.5 text-right">{t(lang, 'amount')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7]">
                  {ledgerEntries.map((entry) => (
                    <tr key={entry.id}>
                      <td className="py-3 pr-4 text-xs text-[#52525B] tabular-nums">
                        {formatDate(entry.createdAt)}
                      </td>
                      <td className="py-3 pr-4">
                        {entry.type === 'income' ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-[#E4E4E7] bg-white px-2 py-0.5 text-xs font-medium text-[#121512]">
                            <ArrowDownLeft className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                            {t(lang, 'income')}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50/70 px-2 py-0.5 text-xs font-medium text-red-800">
                            <ArrowUpRight className="h-3.5 w-3.5 text-[#B91C1C]" aria-hidden="true" />
                            {t(lang, 'expense')}
                          </span>
                        )}
                      </td>
                      <td className="py-3 pr-4 font-medium text-[#121512]">{entry.title}</td>
                      <td
                        className={`py-3 text-right font-semibold tabular-nums ${
                          entry.type === 'income' ? 'text-[#121512]' : 'text-red-800'
                        }`}
                      >
                        {entry.type === 'income' ? '+' : '-'}
                        {formatRupiah(entry.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Pengaturan Tarif */}
      <section className="rounded-xl border border-[#E4E4E7] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-[#121512]">
            {t(lang, 'pricingSettings')}
          </h2>
          {pricingSaved && (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#15803D]">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              {t(lang, 'pricingSaved')}
            </span>
          )}
        </div>

        <form onSubmit={handlePricingSubmit} className="mt-4 grid gap-4 sm:grid-cols-3 sm:items-end">
          <div>
            <label htmlFor="dash-walkin-price" className="mb-1 block text-xs font-medium text-[#52525B]">
              {t(lang, 'dailyVisitorPrice')}
            </label>
            <input
              id="dash-walkin-price"
              type="number"
              min={0}
              step={1}
              required
              value={walkinInput}
              onChange={(e) => setWalkinInput(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] px-3 text-sm font-semibold text-[#121512] tabular-nums"
            />
          </div>
          <div>
            <label htmlFor="dash-member-price" className="mb-1 block text-xs font-medium text-[#52525B]">
              {t(lang, 'memberMonthlyPrice')}
            </label>
            <input
              id="dash-member-price"
              type="number"
              min={0}
              step={1}
              required
              value={memberInput}
              onChange={(e) => setMemberInput(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] px-3 text-sm font-semibold text-[#121512] tabular-nums"
            />
          </div>
          <button
            type="submit"
            className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-[#A84805] px-5 text-sm font-semibold text-white hover:bg-[#8C3B03]"
          >
            {t(lang, 'savePricing')}
          </button>
        </form>
      </section>
    </div>
  )
}
