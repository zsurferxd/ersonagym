import { useEffect, useId, useMemo, useState } from 'react'
import { StaffManagementSection } from '../components/StaffManagementSection'
import { hasStaffPermission } from '../repositories/authRepo'
import { ledgerRepo } from '../repositories/ledgerRepo'
import { memberRepo } from '../repositories/memberRepo'
import { posRepo } from '../repositories/posRepo'
import { settingsRepo } from '../repositories/settingsRepo'
import { shiftRepo } from '../repositories/shiftRepo'
import { visitRepo } from '../repositories/visitRepo'
import {
  buildWhatsAppUrl,
  daysRemaining,
  formatDateTime,
  formatRupiah,
  getLocalDateKey,
} from '../utils/formatters'
import { t, translateCategory } from '../utils/i18n'

function getPresetDates(preset) {
  const now = new Date()
  const todayKey = getLocalDateKey(now.toISOString())
  if (preset === 'today') {
    return { startKey: todayKey, endKey: todayKey }
  }
  if (preset === 'last7Days') {
    const start = new Date(now)
    start.setDate(start.getDate() - 6)
    return { startKey: getLocalDateKey(start.toISOString()), endKey: todayKey }
  }
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
  return { startKey: getLocalDateKey(monthStart.toISOString()), endKey: todayKey }
}

export function OwnerDashboard({
  lang = 'id',
  profile,
  settings,
  members = [],
  visits = [],
  transactions = [],
  ledgerEntries = [],
  activeShift,
  onNavigate,
  onRefresh,
}) {
  const formId = useId()
  const [dashboardSection, setDashboardSection] = useState('finance')

  const [preset, setPreset] = useState('monthThis')
  const [customStart, setCustomStart] = useState(() => getPresetDates('monthThis').startKey)
  const [customEnd, setCustomEnd] = useState(() => getPresetDates('monthThis').endKey)
  const [txFilter, setTxFilter] = useState('all')

  const [ledgerType, setLedgerType] = useState('expense')
  const [ledgerTitle, setLedgerTitle] = useState('')
  const [ledgerCategory, setLedgerCategory] = useState('Operasional')
  const [ledgerAmount, setLedgerAmount] = useState('')
  const [ledgerDate, setLedgerDate] = useState(() => getLocalDateKey(new Date().toISOString()))
  const [savingLedger, setSavingLedger] = useState(false)
  const [ledgerFeedback, setLedgerFeedback] = useState('')

  const [priceDraft, setPriceDraft] = useState(null)
  const walkinPriceInput = priceDraft?.walkin ?? String(settings?.walkinPrice ?? 30000)
  const memberPriceInput = priceDraft?.member ?? String(settings?.memberMonthlyPrice ?? 175000)
  const [savingPricing, setSavingPricing] = useState(false)
  const [pricingSavedMsg, setPricingSavedMsg] = useState('')
  const [confirmDeleteItem, setConfirmDeleteItem] = useState(null)
  const [deletingItem, setDeletingItem] = useState(false)
  const [actionError, setActionError] = useState('')

  useEffect(() => {
    if (!confirmDeleteItem) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape' && !deletingItem) setConfirmDeleteItem(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [confirmDeleteItem, deletingItem])

  const { startKey, endKey } = useMemo(() => {
    if (preset === 'customRange') {
      return {
        startKey: customStart || getPresetDates('monthThis').startKey,
        endKey: customEnd || getPresetDates('monthThis').endKey,
      }
    }
    return getPresetDates(preset)
  }, [preset, customStart, customEnd])

  const summary = useMemo(
    () => posRepo.computeRevenueSummary(transactions, ledgerEntries, startKey, endKey),
    [transactions, ledgerEntries, startKey, endKey]
  )

  const series = useMemo(
    () => posRepo.computeRevenueSeries(transactions, ledgerEntries, startKey, endKey),
    [transactions, ledgerEntries, startKey, endKey]
  )

  const visitorCount = useMemo(
    () => visitRepo.getVisitorCountInRangeFromList(visits, startKey, endKey),
    [visits, startKey, endKey]
  )

  const shiftSummary = useMemo(
    () => shiftRepo.computeShiftSummary(activeShift, transactions),
    [activeShift, transactions]
  )

  const expiringMembers = useMemo(
    () => memberRepo.getExpiringSoonFromList(members, 7),
    [members]
  )

  const combinedRows = useMemo(() => {
    const txRows = transactions
      .filter((tx) => {
        const k = getLocalDateKey(tx.createdAt)
        return k >= startKey && k <= endKey
      })
      .map((tx) => ({
        kind: 'tx',
        id: tx.id,
        createdAt: tx.createdAt,
        title: `${tx.receiptNo} - ${tx.customerName || 'Tamu'}`,
        category: tx.category,
        type: 'income',
        amount: tx.totalAmount,
        paymentMethod: tx.paymentMethod,
      }))

    const ledgerRows = ledgerRepo.getInRangeFromList(ledgerEntries, startKey, endKey).map((e) => ({
      kind: 'ledger',
      id: e.id,
      createdAt: e.createdAt,
      title: e.title,
      category: e.category,
      type: e.type,
      amount: e.amount,
      paymentMethod: e.paymentMethod,
    }))

    return [...txRows, ...ledgerRows]
      .filter((row) => {
        if (txFilter === 'all') return true
        if (txFilter === 'expense') return row.type === 'expense'
        if (txFilter === 'manualIncome') return row.kind === 'ledger' && row.type === 'income'
        return row.category === txFilter
      })
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
  }, [transactions, ledgerEntries, startKey, endKey, txFilter])

  const maxChartVal = Math.max(1, ...series.map((s) => s.total))
  const canManagePricing = hasStaffPermission(profile, 'manage_pricing')
  const canEditTransactions = hasStaffPermission(profile, 'edit_transactions')
  const isOwner = profile?.role === 'owner'

  const effectiveSection = !isOwner && dashboardSection === 'staff' ? 'finance' : dashboardSection

  const dashboardTabs = [
    { id: 'finance', label: 'Lihat Keuangan' },
    { id: 'pricing', label: 'Pengaturan Tarif' },
    ...(isOwner ? [{ id: 'staff', label: 'Pengaturan Akun Karyawan' }] : []),
  ]

  const handleSaveLedger = async (e) => {
    e.preventDefault()
    const amt = Math.round(Number(ledgerAmount) || 0)
    if (!ledgerTitle.trim() || amt <= 0) return
    setSavingLedger(true)
    setActionError('')
    setLedgerFeedback('')
    try {
      await ledgerRepo.addEntry({
        type: ledgerType,
        title: ledgerTitle.trim(),
        category: ledgerCategory.trim() || (ledgerType === 'expense' ? 'Operasional' : 'Lainnya'),
        amount: amt,
        date: ledgerDate,
      })
      setLedgerTitle('')
      setLedgerAmount('')
      setLedgerFeedback(
        ledgerType === 'expense' ? 'Pengeluaran tersimpan.' : 'Pemasukan manual tersimpan.'
      )
      await onRefresh()
    } catch (err) {
      setActionError(err.message || 'Gagal menyimpan catatan kas.')
    } finally {
      setSavingLedger(false)
    }
  }

  const handleSavePricing = async (e) => {
    e.preventDefault()
    if (!canManagePricing) return
    setSavingPricing(true)
    setPricingSavedMsg('')
    setActionError('')
    try {
      await settingsRepo.updatePricing({
        walkinPrice: Number(walkinPriceInput) || 0,
        memberMonthlyPrice: Number(memberPriceInput) || 0,
      })
      setPriceDraft(null)
      setPricingSavedMsg(t(lang, 'pricingSaved'))
      await onRefresh()
    } catch (err) {
      setActionError(err.message || 'Gagal memperbarui tarif.')
    } finally {
      setSavingPricing(false)
    }
  }

  const handleConfirmDelete = async () => {
    if (!confirmDeleteItem) return
    setDeletingItem(true)
    setActionError('')
    try {
      if (confirmDeleteItem.kind === 'tx') {
        await posRepo.deleteTransaction(confirmDeleteItem.id)
      } else {
        await ledgerRepo.deleteEntry(confirmDeleteItem.id)
      }
      setConfirmDeleteItem(null)
      await onRefresh()
    } catch (err) {
      setActionError(err.message || 'Gagal menghapus data.')
    } finally {
      setDeletingItem(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Category Switcher */}
      <nav
        aria-label="Kategori Dashboard Owner"
        className="flex flex-wrap items-center gap-2 rounded-lg border border-border-subtle bg-surface p-2"
      >
        {dashboardTabs.map((tab) => {
          const active = effectiveSection === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setDashboardSection(tab.id)}
              className={`min-h-[40px] rounded-md px-4 text-xs sm:text-sm font-semibold transition-colors ${
                active
                  ? 'bg-brand-primary text-white'
                  : 'bg-canvas text-ink-muted hover:bg-surface-muted hover:text-abyssal'
              }`}
            >
              {tab.label}
            </button>
          )
        })}
      </nav>

      {actionError ? (
        <div
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-signal-danger"
        >
          {actionError}
        </div>
      ) : null}

      {effectiveSection === 'finance' ? (
        <div className="space-y-6">
          {/* Date Range Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-subtle bg-surface p-3.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {['monthThis', 'today', 'last7Days', 'customRange'].map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPreset(key)}
                  className={`min-h-[38px] rounded-md px-3 text-xs font-semibold transition-colors ${
                    preset === key
                      ? 'bg-abyssal text-white'
                      : 'bg-canvas text-ink-muted hover:text-abyssal hover:bg-surface-muted'
                  }`}
                >
                  {t(lang, key)}
                </button>
              ))}
            </div>

            {preset === 'customRange' ? (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <input
                  type="date"
                  aria-label="Tanggal mulai"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="min-h-[36px] rounded border border-border-subtle bg-surface px-2.5 font-mono text-abyssal"
                />
                <span className="text-ink-muted">{t(lang, 'to')}</span>
                <input
                  type="date"
                  aria-label="Tanggal akhir"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="min-h-[36px] rounded border border-border-subtle bg-surface px-2.5 font-mono text-abyssal"
                />
              </div>
            ) : (
              <span className="font-mono text-xs font-medium text-ink-muted tabular-nums">
                {startKey} - {endKey}
              </span>
            )}
          </div>

          {/* Top KPI Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="rounded-lg border border-border-subtle bg-surface p-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                {t(lang, 'revenue')}
              </p>
              <p className="mt-2 font-mono text-2xl font-extrabold text-abyssal tabular-nums">
                {formatRupiah(summary.total)}
              </p>
              <p className="mt-1.5 text-xs text-ink-muted tabular-nums">
                {summary.count} {t(lang, 'transactions')}
              </p>
            </div>

            <div className="rounded-lg border border-border-subtle bg-surface p-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                {t(lang, 'netBalance')}
              </p>
              <p className="mt-2 font-mono text-2xl font-extrabold text-abyssal tabular-nums">
                {formatRupiah(summary.netProfit)}
              </p>
              <p className="mt-1.5 font-mono text-xs text-ink-muted tabular-nums">
                {t(lang, 'expense')}: {formatRupiah(summary.expense)}
              </p>
            </div>

            <div className="rounded-lg border border-border-subtle bg-surface p-5 flex flex-col justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  {t(lang, 'dailyVisitors')}
                </p>
                <p className="mt-2 font-mono text-2xl font-extrabold text-abyssal tabular-nums">
                  {visitorCount}{' '}
                  <span className="font-sans text-sm font-medium text-ink-muted">
                    {t(lang, 'people')}
                  </span>
                </p>
              </div>
              <div>
                <button
                  type="button"
                  onClick={() => onNavigate('visitors')}
                  className="min-h-[34px] rounded border border-border-subtle bg-canvas px-3 text-xs font-semibold text-abyssal hover:bg-surface-muted"
                >
                  {t(lang, 'record')}
                </button>
              </div>
            </div>

            <div className="rounded-lg border border-border-subtle bg-surface p-5 flex flex-col justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  {t(lang, 'cashierShift')}
                </p>
                <p className="mt-2 text-base font-bold text-abyssal truncate">
                  {activeShift
                    ? `${activeShift.shiftLabel} (${activeShift.timeRange})`
                    : t(lang, 'noActiveShift')}
                </p>
                <p className="mt-1 font-mono text-xs text-ink-muted tabular-nums">
                  {activeShift
                    ? `${t(lang, 'drawer')}: ${formatRupiah(shiftSummary?.expectedCash || 0)}`
                    : '-'}
                </p>
              </div>
              <div>
                <button
                  type="button"
                  onClick={() => onNavigate('shift')}
                  className="min-h-[34px] rounded border border-border-subtle bg-canvas px-3 text-xs font-semibold text-abyssal hover:bg-surface-muted"
                >
                  {t(lang, 'manageShift')}
                </button>
              </div>
            </div>
          </div>

          {/* Category Breakdown Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { label: t(lang, 'dailyTicket'), value: summary.tiketHarian },
              { label: t(lang, 'membership'), value: summary.membership },
              { label: t(lang, 'shop'), value: summary.belanja },
              { label: t(lang, 'manualIncome'), value: summary.manualIncome },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-md border border-border-subtle bg-surface px-4 py-3"
              >
                <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  {item.label}
                </p>
                <p className="mt-1 font-mono text-sm font-bold text-abyssal tabular-nums">
                  {formatRupiah(item.value)}
                </p>
              </div>
            ))}
          </div>

          {/* Chart + Ledger + Expiring Members */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            <div className="xl:col-span-8 space-y-6">
              <section className="rounded-lg border border-border-subtle bg-surface p-5 space-y-4">
                <h2 className="text-base font-bold text-abyssal">{t(lang, 'revenueChart')}</h2>
                {series.length === 0 ? (
                  <p className="text-sm text-ink-muted py-8 text-center">
                    {t(lang, 'noTxInCategory')}
                  </p>
                ) : (
                  <div className="h-52 flex items-end gap-2 pt-6 border-b border-border-subtle pb-2 overflow-x-auto">
                    {series.map((bar) => {
                      const pct = Math.max(4, Math.round((bar.total / maxChartVal) * 100))
                      return (
                        <div
                          key={bar.key}
                          className="flex-1 min-w-[34px] h-full flex flex-col justify-end items-center gap-1.5 group"
                          title={`${bar.tooltip}: ${formatRupiah(bar.total)}`}
                        >
                          <span className="font-mono text-[10px] text-ink-muted opacity-0 group-hover:opacity-100 transition-opacity tabular-nums">
                            {bar.total > 0 ? Math.round(bar.total / 1000) + 'k' : '0'}
                          </span>
                          <div
                            className={`w-full max-w-[36px] rounded-t transition-colors ${
                              bar.total > 0
                                ? 'bg-abyssal group-hover:bg-brand-primary'
                                : 'bg-surface-muted'
                            }`}
                            style={{ height: `${bar.total > 0 ? pct : 3}%` }}
                          />
                          <span className="font-mono text-[11px] font-medium text-ink-muted">
                            {bar.label}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>

              <section className="rounded-lg border border-border-subtle bg-surface p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-abyssal">
                    {t(lang, 'ledgerEntryTitle')}
                  </h2>
                  <div className="flex gap-1.5 rounded-md border border-border-subtle bg-canvas p-1">
                    <button
                      type="button"
                      onClick={() => {
                        setLedgerType('expense')
                        setLedgerCategory('Operasional')
                      }}
                      className={`min-h-[32px] rounded px-3 text-xs font-semibold ${
                        ledgerType === 'expense' ? 'bg-abyssal text-white' : 'text-ink-muted'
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
                      className={`min-h-[32px] rounded px-3 text-xs font-semibold ${
                        ledgerType === 'income' ? 'bg-brand-primary text-white' : 'text-ink-muted'
                      }`}
                    >
                      {t(lang, 'income')}
                    </button>
                  </div>
                </div>

                {ledgerFeedback ? (
                  <p className="rounded border border-emerald-200 bg-[#F0FDF4] px-3 py-2 text-xs font-semibold text-signal-success">
                    {ledgerFeedback}
                  </p>
                ) : null}

                <form
                  onSubmit={handleSaveLedger}
                  className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
                >
                  <div>
                    <label
                      htmlFor={`${formId}-title`}
                      className="block text-xs font-semibold text-abyssal mb-1"
                    >
                      {t(lang, 'description')}
                    </label>
                    <input
                      id={`${formId}-title`}
                      type="text"
                      required
                      value={ledgerTitle}
                      onChange={(e) => setLedgerTitle(e.target.value)}
                      placeholder="Listrik, air, servis alat..."
                      className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={`${formId}-cat`}
                      className="block text-xs font-semibold text-abyssal mb-1"
                    >
                      {t(lang, 'category')}
                    </label>
                    <input
                      id={`${formId}-cat`}
                      type="text"
                      value={ledgerCategory}
                      onChange={(e) => setLedgerCategory(e.target.value)}
                      className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={`${formId}-amt`}
                      className="block text-xs font-semibold text-abyssal mb-1"
                    >
                      {t(lang, 'amountRp')}
                    </label>
                    <input
                      id={`${formId}-amt`}
                      type="number"
                      min={1}
                      required
                      value={ledgerAmount}
                      onChange={(e) => setLedgerAmount(e.target.value)}
                      placeholder="150000"
                      className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 font-mono text-sm text-abyssal"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={`${formId}-date`}
                      className="block text-xs font-semibold text-abyssal mb-1"
                    >
                      {t(lang, 'date')}
                    </label>
                    <input
                      id={`${formId}-date`}
                      type="date"
                      value={ledgerDate}
                      onChange={(e) => setLedgerDate(e.target.value)}
                      className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 font-mono text-sm text-abyssal"
                    />
                  </div>
                  <div className="sm:col-span-2 lg:col-span-4 flex justify-end">
                    <button
                      type="submit"
                      disabled={savingLedger}
                      className="min-h-[40px] rounded-md bg-brand-primary px-4 text-xs font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
                    >
                      {savingLedger
                        ? t(lang, 'saving')
                        : ledgerType === 'expense'
                          ? t(lang, 'saveExpense')
                          : t(lang, 'saveIncome')}
                    </button>
                  </div>
                </form>
              </section>

              <section className="rounded-lg border border-border-subtle bg-surface overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-5 py-4">
                  <h2 className="text-base font-bold text-abyssal">
                    {t(lang, 'ledgerSectionTitle')}
                  </h2>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: 'all', label: t(lang, 'all') },
                      { id: 'Tiket Harian', label: t(lang, 'dailyTicket') },
                      { id: 'Membership', label: t(lang, 'membership') },
                      { id: 'Belanja', label: t(lang, 'shop') },
                      { id: 'expense', label: t(lang, 'expense') },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setTxFilter(f.id)}
                        className={`min-h-[32px] rounded px-2.5 text-xs font-semibold ${
                          txFilter === f.id
                            ? 'bg-abyssal text-white'
                            : 'bg-canvas text-ink-muted hover:text-abyssal'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {combinedRows.length === 0 ? (
                  <p className="p-6 text-sm text-ink-muted text-center">
                    {t(lang, 'noTxInCategory')}
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-border-subtle bg-canvas text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                          <th className="py-3 px-4">{t(lang, 'time')}</th>
                          <th className="py-3 px-4">{t(lang, 'description')}</th>
                          <th className="py-3 px-4">{t(lang, 'type')}</th>
                          <th className="py-3 px-4 text-right">{t(lang, 'amount')}</th>
                          {canEditTransactions ? (
                            <th className="py-3 px-4 text-right">{t(lang, 'actions')}</th>
                          ) : null}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-subtle text-xs">
                        {combinedRows.slice(0, 60).map((row) => (
                          <tr key={`${row.kind}-${row.id}`} className="hover:bg-canvas/60">
                            <td className="py-3 px-4 font-mono text-ink-muted tabular-nums whitespace-nowrap">
                              {formatDateTime(row.createdAt)}
                            </td>
                            <td className="py-3 px-4 font-semibold text-abyssal">{row.title}</td>
                            <td className="py-3 px-4">
                              <span className="rounded bg-canvas px-2 py-0.5 text-[11px] font-semibold text-abyssal border border-border-subtle">
                                {translateCategory(lang, row.category)}
                              </span>
                            </td>
                            <td
                              className={`py-3 px-4 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                                row.type === 'expense'
                                  ? 'text-signal-danger'
                                  : 'text-signal-success'
                              }`}
                            >
                              {row.type === 'expense' ? '-' : '+'}
                              {formatRupiah(row.amount)}
                            </td>
                            {canEditTransactions ? (
                              <td className="py-3 px-4 text-right">
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteItem(row)}
                                  className="min-h-[30px] rounded border border-red-200 px-2.5 text-[11px] font-semibold text-signal-danger hover:bg-red-50"
                                >
                                  {t(lang, 'deleteBtn')}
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
            </div>

            <div className="xl:col-span-4 space-y-6">
              <section className="rounded-lg border border-border-subtle bg-surface overflow-hidden">
                <div className="border-b border-border-subtle px-5 py-4">
                  <h2 className="text-base font-bold text-abyssal">
                    {t(lang, 'expiringMembers')}
                  </h2>
                </div>

                {expiringMembers.length === 0 ? (
                  <p className="p-5 text-sm text-ink-muted">{t(lang, 'allMembersSafe')}</p>
                ) : (
                  <ul className="divide-y divide-border-subtle">
                    {expiringMembers.map((m) => {
                      const left = daysRemaining(m.endDate)
                      const msg = `Halo ${m.name}, keanggotaan Costa Gym (${m.memberCode}) Anda tinggal ${left} hari lagi. Yuk perpanjang agar tetap aktif berlatih!`
                      const waHref = buildWhatsAppUrl(m.phone, msg)
                      return (
                        <li key={m.id} className="p-4 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-abyssal truncate">{m.name}</p>
                            <p className="font-mono text-xs text-[#92400E] font-semibold">
                              {m.memberCode} · {t(lang, 'daysLeft')} {left} {t(lang, 'days')}
                            </p>
                          </div>
                          {waHref ? (
                            <a
                              href={waHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="shrink-0 min-h-[34px] inline-flex items-center rounded border border-amber-300 bg-[#FEF3C7] px-2.5 text-xs font-semibold text-[#92400E] hover:bg-amber-200"
                            >
                              {t(lang, 'remindWa')}
                            </a>
                          ) : null}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </section>
            </div>
          </div>
        </div>
      ) : effectiveSection === 'pricing' ? (
        <section className="max-w-lg rounded-lg border border-border-subtle bg-surface p-6 space-y-4">
          <div>
            <h2 className="text-base font-bold text-abyssal">{t(lang, 'pricingSettings')}</h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Atur tarif tiket harian pengunjung walk-in dan iuran membership bulanan Costa Gym.
            </p>
          </div>

          {pricingSavedMsg ? (
            <p className="rounded border border-emerald-200 bg-[#F0FDF4] px-3 py-2 text-xs font-semibold text-signal-success">
              {pricingSavedMsg}
            </p>
          ) : null}

          <form onSubmit={handleSavePricing} className="space-y-4">
            <div>
              <label
                htmlFor={`${formId}-walkin-price`}
                className="block text-xs font-semibold text-abyssal mb-1"
              >
                {t(lang, 'dailyVisitorPrice')}
              </label>
              <input
                id={`${formId}-walkin-price`}
                type="number"
                min={0}
                disabled={!canManagePricing}
                value={walkinPriceInput}
                onChange={(e) =>
                  setPriceDraft((prev) => ({
                    walkin: e.target.value,
                    member: prev?.member ?? String(settings?.memberMonthlyPrice ?? 175000),
                  }))
                }
                className="w-full min-h-[42px] rounded-md border border-border-subtle bg-surface px-3 font-mono text-sm text-abyssal disabled:bg-canvas"
              />
            </div>

            <div>
              <label
                htmlFor={`${formId}-member-price`}
                className="block text-xs font-semibold text-abyssal mb-1"
              >
                {t(lang, 'memberMonthlyPrice')}
              </label>
              <input
                id={`${formId}-member-price`}
                type="number"
                min={0}
                disabled={!canManagePricing}
                value={memberPriceInput}
                onChange={(e) =>
                  setPriceDraft((prev) => ({
                    walkin: prev?.walkin ?? String(settings?.walkinPrice ?? 30000),
                    member: e.target.value,
                  }))
                }
                className="w-full min-h-[42px] rounded-md border border-border-subtle bg-surface px-3 font-mono text-sm text-abyssal disabled:bg-canvas"
              />
            </div>

            {canManagePricing ? (
              <button
                type="submit"
                disabled={savingPricing}
                className="w-full min-h-[44px] rounded-md bg-brand-primary px-4 text-xs font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
              >
                {savingPricing ? t(lang, 'saving') : t(lang, 'savePricing')}
              </button>
            ) : (
              <p className="text-xs text-ink-muted">
                Hanya Owner atau Staff berizin yang dapat mengubah tarif.
              </p>
            )}
          </form>
        </section>
      ) : (
        <StaffManagementSection currentProfile={profile} lang={lang} />
      )}

      {/* Confirm Delete Modal */}
      {confirmDeleteItem ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label={t(lang, 'close')}
            onClick={deletingItem ? undefined : () => setConfirmDeleteItem(null)}
            className="fixed inset-0 bg-abyssal/50 cursor-default"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-delete-row-title"
            className="relative z-10 w-full max-w-sm rounded-lg border border-border-subtle bg-surface p-5 shadow-xl space-y-4"
          >
            <h3 id="confirm-delete-row-title" className="text-base font-bold text-abyssal">
              Hapus {confirmDeleteItem.kind === 'tx' ? 'Transaksi' : 'Catatan Kas'}?
            </h3>
            <p className="text-sm text-ink-muted">
              Hapus <strong className="text-abyssal">{confirmDeleteItem.title}</strong> senilai{' '}
              <span className="font-mono font-bold text-abyssal">
                {formatRupiah(confirmDeleteItem.amount)}
              </span>
              ?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deletingItem}
                onClick={() => setConfirmDeleteItem(null)}
                className="min-h-[40px] rounded-md border border-border-subtle bg-surface px-4 text-xs font-semibold text-abyssal hover:bg-surface-muted"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="button"
                disabled={deletingItem}
                onClick={handleConfirmDelete}
                className="min-h-[40px] rounded-md bg-signal-danger px-4 text-xs font-semibold text-white disabled:opacity-60"
              >
                {deletingItem ? t(lang, 'saving') : t(lang, 'deleteBtn')}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
