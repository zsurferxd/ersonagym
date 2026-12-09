import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { DailyBookkeepingSection } from '../components/DailyBookkeepingSection'
import { DayDetailPanel } from '../components/DayDetailPanel'
import { DeleteOrRequestModal } from '../components/DeleteOrRequestModal'
import { QrisProofUpload } from '../components/QrisProofUpload'
import { QrisProofViewer } from '../components/QrisProofViewer'
import { StaffManagementSection } from '../components/StaffManagementSection'
import { TransactionHistoryPrintSheet } from '../components/TransactionHistoryPrintSheet'
import { canDirectDeleteHistory, hasStaffPermission } from '../repositories/authRepo'
import { ledgerRepo } from '../repositories/ledgerRepo'
import { posRepo } from '../repositories/posRepo'
import {
  DEFAULT_PRICING_CONFIG,
  DEFAULT_WA_RECEIPT_TEMPLATE,
  formatWaReceiptMessage,
  settingsRepo,
} from '../repositories/settingsRepo'
import { shiftRepo } from '../repositories/shiftRepo'
import { visitRepo } from '../repositories/visitRepo'
import { buildDailyBookkeeping } from '../utils/bookkeeping'
import {
  formatDateTime,
  formatRupiah,
  getLocalDateKey,
  reportStartKey,
} from '../utils/formatters'
import { t } from '../utils/i18n'
import { useTodayKey } from '../utils/useTodayKey'

const MONTH_OPTIONS = [
  { value: '01', label: 'Januari' },
  { value: '02', label: 'Februari' },
  { value: '03', label: 'Maret' },
  { value: '04', label: 'April' },
  { value: '05', label: 'Mei' },
  { value: '06', label: 'Juni' },
  { value: '07', label: 'Juli' },
  { value: '08', label: 'Agustus' },
  { value: '09', label: 'September' },
  { value: '10', label: 'Oktober' },
  { value: '11', label: 'November' },
  { value: '12', label: 'Desember' },
]

function getLastDayOfMonth(year, month) {
  const d = new Date(Date.UTC(Number(year), Number(month), 0))
  return String(d.getUTCDate()).padStart(2, '0')
}

function formatDayHeadingId(dateKey) {
  const dt = new Date(`${dateKey}T12:00:00+07:00`)
  if (Number.isNaN(dt.getTime())) return dateKey
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(dt)
}

function getPresetDates(preset, todayKey) {
  return { startKey: reportStartKey(preset, todayKey), endKey: todayKey }
}

const TEMPLATE_SNIPPETS = [
  { label: '+ No. Struk', token: '{no_struk}' },
  { label: '+ Tanggal', token: '{tanggal}' },
  { label: '+ Nama Pelanggan', token: '{nama}' },
  { label: '+ Kategori', token: '{kategori}' },
  { label: '+ Daftar Item', token: '{rincian}' },
  { label: '+ Total Bayar', token: '{total}' },
  { label: '+ Metode Bayar', token: '{metode}' },
  { label: '+ Link Kartu Member', token: '{link_kartu}' },
]

const DAY_OPTIONS = [
  { value: 1, label: 'Sen' },
  { value: 2, label: 'Sel' },
  { value: 3, label: 'Rab' },
  { value: 4, label: 'Kam' },
  { value: 5, label: 'Jum' },
  { value: 6, label: 'Sab' },
  { value: 0, label: 'Min' },
]

export function OwnerDashboard({
  lang = 'id',
  profile,
  settings,
  members = [],
  visits = [],
  transactions = [],
  ledgerEntries = [],
  cashierExpenses = [],
  activeShift,
  onNavigate,
  onRefresh,
  onOpenSavedReceipt,
}) {
  const formId = useId()
  const todayKey = useTodayKey()
  const prevTodayRef = useRef(todayKey)
  const [dashboardSection, setDashboardSection] = useState('finance')
  const [selectedChartBarKey, setSelectedChartBarKey] = useState(null)
  const [chartGranularity, setChartGranularity] = useState(null) // null (auto) | 'daily' | 'weekly' | 'monthly' | 'yearly'

  const [bookkeepingMode, setBookkeepingMode] = useState('month') // 'month' | 'year'
  const [bookkeepingYear, setBookkeepingYear] = useState(() => todayKey.slice(0, 4))
  const [bookkeepingMonth, setBookkeepingMonth] = useState(() => todayKey.slice(5, 7))

  const [preset, setPreset] = useState('monthThis')
  const [customStart, setCustomStart] = useState(() => getPresetDates('monthThis', todayKey).startKey)
  const [customEnd, setCustomEnd] = useState(() => getPresetDates('monthThis', todayKey).endKey)
  const [txFilter, setTxFilter] = useState('all')
  const [showAllLedgerRows, setShowAllLedgerRows] = useState(false)
  const [printCombinedJob, setPrintCombinedJob] = useState(null)

  const [ledgerType, setLedgerType] = useState('expense')
  const [ledgerTitle, setLedgerTitle] = useState('')
  const [ledgerCategory, setLedgerCategory] = useState('Operasional')
  const [ledgerAmount, setLedgerAmount] = useState('')
  const [ledgerDate, setLedgerDate] = useState(() => todayKey)
  const [ledgerReceiptWebp, setLedgerReceiptWebp] = useState(null)
  const [activeReceiptUrl, setActiveReceiptUrl] = useState(null)
  const [savingLedger, setSavingLedger] = useState(false)
  const [ledgerFeedback, setLedgerFeedback] = useState('')

  useEffect(() => {
    const prevToday = prevTodayRef.current
    if (prevToday === todayKey) return
    prevTodayRef.current = todayKey
    setLedgerDate((d) => (d === prevToday ? todayKey : d))
    setCustomEnd((end) => (end === prevToday ? todayKey : end))
  }, [todayKey])

  const [memberPriceDraft, setMemberPriceDraft] = useState(null)
  const memberPriceInput =
    memberPriceDraft ?? String(settings?.memberMonthlyPrice ?? 175000)

  const [pricingConfigDraft, setPricingConfigDraft] = useState(null)
  const pricingConfig = pricingConfigDraft ?? settings?.pricingConfig ?? DEFAULT_PRICING_CONFIG
  const [savingPricingConfig, setSavingPricingConfig] = useState(false)
  const [pricingConfigSavedMsg, setPricingConfigSavedMsg] = useState('')

  const waTextareaRef = useRef(null)
  const [waTemplateDraft, setWaTemplateDraft] = useState(null)
  const waTemplateInput =
    waTemplateDraft ?? (settings?.waReceiptTemplate || DEFAULT_WA_RECEIPT_TEMPLATE)
  const [savingWaTemplate, setSavingWaTemplate] = useState(false)
  const [waSavedMsg, setWaSavedMsg] = useState('')

  const [deleteTxTarget, setDeleteTxTarget] = useState(null)
  const [confirmDeleteLedger, setConfirmDeleteLedger] = useState(null)
  const [deletingLedger, setDeletingLedger] = useState(false)
  const [actionFeedback, setActionFeedback] = useState('')
  const [actionError, setActionError] = useState('')

  useEffect(() => {
    if (!confirmDeleteLedger) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape' && !deletingLedger) setConfirmDeleteLedger(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [confirmDeleteLedger, deletingLedger])

  const { startKey, endKey } = useMemo(() => {
    if (preset === 'customRange') {
      const defaults = getPresetDates('monthThis', todayKey)
      return {
        startKey: customStart || defaults.startKey,
        endKey: customEnd || defaults.endKey,
      }
    }
    return getPresetDates(preset, todayKey)
  }, [preset, customStart, customEnd, todayKey])

  const summary = useMemo(
    () => posRepo.computeRevenueSummary(transactions, ledgerEntries, startKey, endKey, cashierExpenses),
    [transactions, ledgerEntries, startKey, endKey, cashierExpenses]
  )

  const chartRangeMeta = useMemo(() => {
    const s = new Date(`${startKey}T12:00:00Z`)
    const e = new Date(`${endKey}T12:00:00Z`)
    const totalDays =
      Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())
        ? 1
        : Math.max(1, Math.round((e - s) / (1000 * 60 * 60 * 24)) + 1)
    const spansMultipleMonths = startKey.slice(0, 7) !== endKey.slice(0, 7)

    const options = []
    if (totalDays <= 93) options.push({ id: 'daily', label: 'Harian' })
    if (totalDays > 7 && totalDays <= 366) options.push({ id: 'weekly', label: 'Mingguan' })
    if (spansMultipleMonths || totalDays > 31) options.push({ id: 'monthly', label: 'Bulanan' })
    if (totalDays > 365) options.push({ id: 'yearly', label: 'Tahunan' })
    if (options.length === 0) options.push({ id: 'daily', label: 'Harian' })

    const defaultMode =
      totalDays <= 31
        ? 'daily'
        : totalDays <= 180
          ? 'weekly'
          : totalDays <= 730
            ? 'monthly'
            : 'yearly'

    return { totalDays, options, defaultMode }
  }, [startKey, endKey])

  const effectiveChartGranularity = useMemo(() => {
    const allowed = new Set(chartRangeMeta.options.map((o) => o.id))
    if (chartGranularity && allowed.has(chartGranularity)) return chartGranularity
    if (allowed.has(chartRangeMeta.defaultMode)) return chartRangeMeta.defaultMode
    return chartRangeMeta.options[0].id
  }, [chartGranularity, chartRangeMeta])

  const series = useMemo(
    () =>
      posRepo.computeRevenueSeries(
        transactions,
        ledgerEntries,
        startKey,
        endKey,
        effectiveChartGranularity
      ),
    [transactions, ledgerEntries, startKey, endKey, effectiveChartGranularity]
  )

  const visitorCount = useMemo(
    () => visitRepo.getVisitorCountInRangeFromList(visits, startKey, endKey),
    [visits, startKey, endKey]
  )

  const shiftSummary = useMemo(
    () => shiftRepo.computeShiftSummary(activeShift, transactions, cashierExpenses),
    [activeShift, transactions, cashierExpenses]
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
        receiptNo: tx.receiptNo || '-',
        customerName: tx.customerName || 'Tamu',
        title: `${tx.receiptNo} - ${tx.customerName || 'Tamu'}`,
        category: tx.category,
        type: 'income',
        amount: tx.totalAmount,
        discountAmount: Number(tx.discountAmount || 0),
        items: Array.isArray(tx.items) ? tx.items : [],
        paymentMethod: tx.paymentMethod,
        recordedByName: tx.recordedByName || '',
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
      receiptUrl: e.receiptUrl || null,
      recordedByName: e.recordedByName || '',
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

  const printableCombinedRows = useMemo(() => {
    return combinedRows.map((row) => {
      const itemsSummary =
        row.kind === 'tx'
          ? (row.items || [])
              .map((item) => {
                const qty = Number(item.qty || 1)
                const lineTotal = Number(item.price || 0) * qty
                return lineTotal > 0
                  ? `${item.name} x${qty} (${formatRupiah(lineTotal)})`
                  : `${item.name} x${qty}`
              })
              .join(', ')
          : row.type === 'expense'
            ? 'Pengeluaran Manual'
            : 'Pemasukan Manual'
      return {
        id: `${row.kind}-${row.id}`,
        createdAt: row.createdAt,
        receiptNo: row.kind === 'tx' ? row.receiptNo : '-',
        customerOrTitle: row.kind === 'tx' ? row.customerName : row.title,
        category: row.category || (row.type === 'expense' ? 'Pengeluaran' : 'Lainnya'),
        type: row.type,
        paymentMethod: row.paymentMethod || '-',
        recordedByName: row.recordedByName || 'Staf Costa Gym',
        itemsSummary,
        discountAmount: Number(row.discountAmount || 0),
        amount: Number(row.amount || 0),
      }
    })
  }, [combinedRows])

  const maxChartVal = Math.max(1, ...series.map((s) => s.total))
  const canManagePricing = hasStaffPermission(profile, 'manage_pricing')
  const isOwner = profile?.role === 'owner'

  const effectiveSection = !isOwner && dashboardSection === 'staff' ? 'finance' : dashboardSection

  const dashboardTabs = [
    { id: 'finance', label: 'Ringkasan' },
    { id: 'bookkeeping', label: 'Pembukuan' },
    { id: 'ledger', label: 'Catat Pengeluaran' },
    { id: 'pricing', label: 'Pengaturan' },
    ...(isOwner ? [{ id: 'staff', label: 'Pengaturan Akun Karyawan' }] : []),
  ]

  const availableYears = useMemo(() => {
    const currentYear = Number(todayKey.slice(0, 4)) || 2026
    const set = new Set([currentYear - 1, currentYear, currentYear + 1])
    transactions.forEach((tx) => {
      const y = Number(getLocalDateKey(tx.createdAt).slice(0, 4))
      if (y >= 2020 && y <= 2100) set.add(y)
    })
    ledgerEntries.forEach((e) => {
      const y = Number(getLocalDateKey(e.createdAt).slice(0, 4))
      if (y >= 2020 && y <= 2100) set.add(y)
    })
    return Array.from(set).sort((a, b) => b - a).map(String)
  }, [todayKey, transactions, ledgerEntries])

  const bookkeepingRange = useMemo(() => {
    const curYear = todayKey.slice(0, 4)
    const curMonth = todayKey.slice(5, 7)
    if (bookkeepingMode === 'year') {
      const start = `${bookkeepingYear}-01-01`
      const end = bookkeepingYear === curYear ? todayKey : `${bookkeepingYear}-12-31`
      return { startKey: start, endKey: end, label: `Tahun ${bookkeepingYear}` }
    }
    const start = `${bookkeepingYear}-${bookkeepingMonth}-01`
    const monthEnd = `${bookkeepingYear}-${bookkeepingMonth}-${getLastDayOfMonth(bookkeepingYear, bookkeepingMonth)}`
    const end = bookkeepingYear === curYear && bookkeepingMonth === curMonth ? todayKey : monthEnd
    const monthName = MONTH_OPTIONS.find((m) => m.value === bookkeepingMonth)?.label || bookkeepingMonth
    return { startKey: start, endKey: end, label: `${monthName} ${bookkeepingYear}` }
  }, [bookkeepingMode, bookkeepingYear, bookkeepingMonth, todayKey])

  const selectedChartBar = useMemo(
    () => series.find((b) => b.key === selectedChartBarKey) || null,
    [series, selectedChartBarKey]
  )

  const selectedChartPeriodDetail = useMemo(() => {
    if (!selectedChartBar) return null
    const { days } = buildDailyBookkeeping({
      startKey: selectedChartBar.startKey,
      endKey: selectedChartBar.endKey,
      transactions,
      members,
      visits,
      ledgerEntries,
      cashierExpenses,
    })
    if (days.length === 0) return null
    if (days.length === 1) return days[0]

    const merged = {
      dateKey: selectedChartBar.startKey,
      transactions: [],
      newMembers: [],
      manualIncomes: [],
      expenses: [],
      transactionCount: 0,
      newMemberCount: 0,
      renewCount: 0,
      visitorPeopleCount: 0,
      byCategory: { tiketHarian: 0, membership: 0, belanja: 0 },
      byMethod: { Tunai: 0, QRIS: 0, Transfer: 0 },
      incomeFromTx: 0,
      manualIncomeTotal: 0,
      totalIncome: 0,
      totalExpense: 0,
      netBalance: 0,
      hasActivity: false,
    }
    for (const d of days) {
      merged.transactions.push(...d.transactions)
      merged.newMembers.push(...d.newMembers)
      merged.manualIncomes.push(...d.manualIncomes)
      merged.expenses.push(...d.expenses)
      merged.transactionCount += d.transactionCount
      merged.newMemberCount += d.newMemberCount
      merged.renewCount += d.renewCount
      merged.visitorPeopleCount += d.visitorPeopleCount
      merged.byCategory.tiketHarian += d.byCategory.tiketHarian
      merged.byCategory.membership += d.byCategory.membership
      merged.byCategory.belanja += d.byCategory.belanja
      merged.byMethod.Tunai += d.byMethod.Tunai
      merged.byMethod.QRIS += d.byMethod.QRIS
      merged.byMethod.Transfer += d.byMethod.Transfer
      merged.incomeFromTx += d.incomeFromTx
      merged.manualIncomeTotal += d.manualIncomeTotal
      merged.totalIncome += d.totalIncome
      merged.totalExpense += d.totalExpense
      merged.netBalance += d.netBalance
      if (d.hasActivity) merged.hasActivity = true
    }
    merged.transactions.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    merged.newMembers.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    merged.manualIncomes.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    merged.expenses.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    return merged
  }, [selectedChartBar, transactions, members, visits, ledgerEntries, cashierExpenses])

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
        receiptWebp: ledgerType === 'expense' ? ledgerReceiptWebp : null,
      })
      setLedgerTitle('')
      setLedgerAmount('')
      setLedgerReceiptWebp(null)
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

  const handleSavePricingConfig = async (e) => {
    e.preventDefault()
    if (!canManagePricing) return
    setSavingPricingConfig(true)
    setPricingConfigSavedMsg('')
    setActionError('')
    try {
      await settingsRepo.updatePricing({
        walkinPrice: settings?.walkinPrice ?? 30000,
        memberMonthlyPrice: Number(memberPriceInput) || 0,
        pricingConfig,
      })
      setPricingConfigDraft(null)
      setMemberPriceDraft(null)
      setPricingConfigSavedMsg('Kategori & jadwal tarif berhasil disimpan.')
      await onRefresh()
    } catch (err) {
      setActionError(err.message || 'Gagal memperbarui jadwal tarif.')
    } finally {
      setSavingPricingConfig(false)
    }
  }

  const updatePricingConfig = (updater) => {
    setPricingConfigDraft((prev) => {
      const base = prev ?? settings?.pricingConfig ?? DEFAULT_PRICING_CONFIG
      return updater({
        categories: [...base.categories],
        schedules: base.schedules.map((s) => ({ ...s, days: [...s.days], prices: { ...s.prices } })),
        overrides: base.overrides.map((o) => ({ ...o })),
      })
    })
  }

  const addCategory = () => {
    updatePricingConfig((config) => ({
      ...config,
      categories: [
        ...config.categories,
        { id: `cat_${Date.now().toString(36)}`, name: 'Kategori Baru' },
      ],
    }))
  }

  const renameCategory = (id, name) => {
    updatePricingConfig((config) => ({
      ...config,
      categories: config.categories.map((c) => (c.id === id ? { ...c, name } : c)),
    }))
  }

  const removeCategory = (id) => {
    updatePricingConfig((config) => ({
      ...config,
      categories: config.categories.filter((c) => c.id !== id),
      schedules: config.schedules.map((s) => {
        const prices = { ...s.prices }
        delete prices[id]
        return { ...s, prices }
      }),
    }))
  }

  const addSchedule = () => {
    updatePricingConfig((config) => ({
      ...config,
      schedules: [
        ...config.schedules,
        { id: `sched_${Date.now().toString(36)}`, name: 'Jadwal Baru', days: [], prices: {} },
      ],
    }))
  }

  const updateSchedule = (id, patch) => {
    updatePricingConfig((config) => ({
      ...config,
      schedules: config.schedules.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    }))
  }

  const toggleScheduleDay = (id, day) => {
    updatePricingConfig((config) => {
      const wasActive = Boolean(config.schedules.find((s) => s.id === id)?.days.includes(day))
      return {
        ...config,
        // A weekday can belong to only one schedule; enabling it here clears it elsewhere.
        schedules: config.schedules.map((s) => {
          if (s.id === id) {
            return {
              ...s,
              days: wasActive ? s.days.filter((d) => d !== day) : [...s.days, day],
            }
          }
          return wasActive ? s : { ...s, days: s.days.filter((d) => d !== day) }
        }),
      }
    })
  }

  const removeSchedule = (id) => {
    updatePricingConfig((config) => ({
      ...config,
      schedules: config.schedules.filter((s) => s.id !== id),
      overrides: config.overrides.filter((o) => o.scheduleId !== id),
    }))
  }

  const addOverride = () => {
    updatePricingConfig((config) => ({
      ...config,
      overrides: [
        ...config.overrides,
        {
          date: todayKey,
          scheduleId: config.schedules[0]?.id || '',
          note: '',
        },
      ],
    }))
  }

  const updateOverride = (index, patch) => {
    updatePricingConfig((config) => ({
      ...config,
      overrides: config.overrides.map((o, i) => (i === index ? { ...o, ...patch } : o)),
    }))
  }

  const removeOverride = (index) => {
    updatePricingConfig((config) => ({
      ...config,
      overrides: config.overrides.filter((_, i) => i !== index),
    }))
  }

  const handleSaveWaTemplate = async (e) => {
    e.preventDefault()
    if (!canManagePricing) return
    setSavingWaTemplate(true)
    setWaSavedMsg('')
    setActionError('')
    try {
      await settingsRepo.updateWaTemplate(waTemplateInput)
      setWaTemplateDraft(null)
      setWaSavedMsg('Template pesan WhatsApp berhasil disimpan.')
      await onRefresh()
    } catch (err) {
      setActionError(err.message || 'Gagal memperbarui template WhatsApp.')
    } finally {
      setSavingWaTemplate(false)
    }
  }

  const handleInsertSnippet = (token) => {
    if (!canManagePricing) return
    const el = waTextareaRef.current
    if (!el) {
      setWaTemplateDraft(`${waTemplateInput}${waTemplateInput.endsWith('\n') ? '' : ' '}${token}`)
      return
    }
    const start = el.selectionStart ?? waTemplateInput.length
    const end = el.selectionEnd ?? waTemplateInput.length
    const nextText =
      waTemplateInput.slice(0, start) + token + waTemplateInput.slice(end)
    setWaTemplateDraft(nextText)
    requestAnimationFrame(() => {
      el.focus()
      const caret = start + token.length
      el.setSelectionRange(caret, caret)
    })
  }

  const handleConfirmDeleteLedger = async () => {
    if (!confirmDeleteLedger) return
    setDeletingLedger(true)
    setActionError('')
    try {
      await ledgerRepo.deleteEntry(confirmDeleteLedger.id)
      setConfirmDeleteLedger(null)
      setActionFeedback('Catatan kas dipindahkan ke Tong Sampah (otomatis bersih 3 bulan).')
      await onRefresh()
    } catch (err) {
      setActionError(err.message || 'Gagal menghapus catatan kas.')
    } finally {
      setDeletingLedger(false)
    }
  }

  const updatePricingField = (field, val) => {
    if (field === 'member') setMemberPriceDraft(val)
  }

  const waPreviewText = useMemo(
    () =>
      formatWaReceiptMessage({
        template: waTemplateInput,
        receiptNo: 'INV-20261202-A1B2C3',
        dateText: '02 Des 2026, 14.30',
        customerName: 'Budi Santoso',
        category: 'Membership',
        itemLines: '-Membership Baru (1 Bulan) x1: Rp175.000',
        totalText: 'Rp175.000',
        paymentMethod: 'QRIS',
        memberCardUrl: 'https://costagym.ersona.site/member/contoh-kartu',
      }),
    [waTemplateInput]
  )

  const dateRangeToolbar = (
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
  )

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
              className={`min-h-[40px] rounded-md px-4 text-xs sm:text-sm font-semibold transition-colors ${active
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

      {actionFeedback ? (
        <div
          role="status"
          className="rounded-md border border-emerald-200 bg-[#F0FDF4] px-4 py-3 text-xs font-semibold text-signal-success"
        >
          {actionFeedback}
        </div>
      ) : null}

      {effectiveSection === 'finance' ? (
        <div className="space-y-6">
          {dateRangeToolbar}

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

          {/* Revenue Chart */}
          <section className="rounded-lg border border-border-subtle bg-surface p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-abyssal">{t(lang, 'revenueChart')}</h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Klik salah satu batang grafik untuk melihat rincian transaksi periode tersebut di bawah.
                </p>
              </div>
              {chartRangeMeta.options.length > 1 ? (
                <div className="inline-flex flex-wrap rounded-md border border-border-subtle bg-canvas p-1 gap-1">
                  {chartRangeMeta.options.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setChartGranularity(opt.id)
                        setSelectedChartBarKey(null)
                      }}
                      className={`min-h-[32px] rounded px-2.5 text-xs font-semibold ${
                        effectiveChartGranularity === opt.id
                          ? 'bg-abyssal text-white'
                          : 'text-ink-muted hover:text-abyssal'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            {series.length === 0 ? (
              <p className="text-sm text-ink-muted py-8 text-center">
                {t(lang, 'noTxInCategory')}
              </p>
            ) : (
              <div className="h-52 flex items-end gap-2 pt-6 border-b border-border-subtle pb-2 overflow-x-auto">
                {series.map((bar) => {
                  const pct = Math.max(4, Math.round((bar.total / maxChartVal) * 100))
                  const isSelected = selectedChartBar?.key === bar.key
                  return (
                    <button
                      key={bar.key}
                      type="button"
                      onClick={() =>
                        setSelectedChartBarKey((prev) => (prev === bar.key ? null : bar.key))
                      }
                      className="flex-1 min-w-[34px] h-full flex flex-col justify-end items-center gap-1.5 group cursor-pointer"
                      title={`${bar.tooltip}: ${formatRupiah(bar.total)} (klik untuk detail)`}
                    >
                      <span
                        className={`font-mono text-[10px] transition-opacity tabular-nums ${
                          isSelected
                            ? 'text-brand-primary-hover font-bold opacity-100'
                            : 'text-ink-muted opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        {bar.total > 0 ? Math.round(bar.total / 1000) + 'k' : '0'}
                      </span>
                      <div
                        className={`w-full max-w-[36px] rounded-t transition-colors ${
                          isSelected
                            ? 'bg-brand-primary ring-2 ring-brand-primary/30'
                            : bar.total > 0
                              ? 'bg-abyssal group-hover:bg-brand-primary'
                              : 'bg-surface-muted group-hover:bg-border-subtle'
                        }`}
                        style={{ height: `${bar.total > 0 ? pct : 3}%` }}
                      />
                      <span
                        className={`font-mono text-[11px] whitespace-nowrap ${
                          isSelected ? 'font-bold text-brand-primary-hover' : 'font-medium text-ink-muted'
                        }`}
                      >
                        {bar.label}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
          </section>

          {/* Selected Bar Detail directly below Revenue Chart (works for Harian, Mingguan, Bulanan, Tahunan) */}
          {selectedChartBar && selectedChartPeriodDetail ? (
            <section className="rounded-lg border border-brand-border bg-surface overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle bg-canvas/70 px-5 py-3.5">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-brand-primary-hover">
                    {selectedChartBar.startKey === selectedChartBar.endKey
                      ? 'Detail Hari Terpilih'
                      : 'Detail Periode Terpilih'}
                  </p>
                  <h3 className="text-base font-bold text-abyssal">
                    {selectedChartBar.startKey === selectedChartBar.endKey
                      ? formatDayHeadingId(selectedChartBar.startKey)
                      : `${selectedChartBar.tooltip} (${selectedChartBar.startKey} – ${selectedChartBar.endKey})`}
                  </h3>
                </div>
                <div className="flex flex-wrap items-center gap-4">
                  <div className="flex items-center gap-4 text-right text-xs">
                    <div>
                      <p className="text-[10px] font-semibold uppercase text-ink-muted">Pendapatan</p>
                      <p className="font-mono font-bold text-abyssal tabular-nums">
                        {formatRupiah(selectedChartPeriodDetail.totalIncome)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold uppercase text-ink-muted">Pengeluaran</p>
                      <p className="font-mono font-bold text-signal-danger tabular-nums">
                        {selectedChartPeriodDetail.totalExpense > 0
                          ? `-${formatRupiah(selectedChartPeriodDetail.totalExpense)}`
                          : 'Rp0'}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold uppercase text-ink-muted">Bersih</p>
                      <p className="font-mono font-extrabold text-signal-success tabular-nums">
                        {selectedChartPeriodDetail.netBalance < 0 ? '-' : ''}
                        {formatRupiah(Math.abs(selectedChartPeriodDetail.netBalance))}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedChartBarKey(null)}
                    className="min-h-[32px] rounded-md border border-border-subtle bg-surface px-3 text-xs font-semibold text-ink-muted hover:text-abyssal"
                  >
                    Tutup
                  </button>
                </div>
              </div>
              <div className="p-5 bg-canvas/40">
                <DayDetailPanel
                  day={selectedChartPeriodDetail}
                  lang={lang}
                  onOpenSavedReceipt={onOpenSavedReceipt}
                  onViewReceiptUrl={setActiveReceiptUrl}
                />
              </div>
            </section>
          ) : (
            <div className="rounded-lg border border-dashed border-border-subtle bg-surface/60 px-5 py-4 text-center text-xs text-ink-muted">
              Klik salah satu batang pada <strong className="text-abyssal">Grafik Pendapatan</strong> di atas untuk melihat rincian transaksi pada periode tersebut.
            </div>
          )}
        </div>
      ) : effectiveSection === 'bookkeeping' ? (
        <div className="space-y-5">
          {/* Bookkeeping Month / Year Toolbar */}
          <div className="rounded-lg border border-border-subtle bg-surface p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-md border border-border-subtle bg-canvas p-1 gap-1">
                <button
                  type="button"
                  onClick={() => setBookkeepingMode('month')}
                  className={`min-h-[34px] rounded px-3 text-xs font-semibold ${
                    bookkeepingMode === 'month'
                      ? 'bg-abyssal text-white'
                      : 'text-ink-muted hover:text-abyssal'
                  }`}
                >
                  Per Bulan
                </button>
                <button
                  type="button"
                  onClick={() => setBookkeepingMode('year')}
                  className={`min-h-[34px] rounded px-3 text-xs font-semibold ${
                    bookkeepingMode === 'year'
                      ? 'bg-abyssal text-white'
                      : 'text-ink-muted hover:text-abyssal'
                  }`}
                >
                  Per Tahun
                </button>
              </div>

              {bookkeepingMode === 'month' ? (
                <select
                  aria-label="Pilih bulan pembukuan"
                  value={bookkeepingMonth}
                  onChange={(e) => setBookkeepingMonth(e.target.value)}
                  className="min-h-[38px] rounded-md border border-border-subtle bg-canvas px-3 text-xs font-semibold text-abyssal"
                >
                  {MONTH_OPTIONS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              ) : null}

              <select
                aria-label="Pilih tahun pembukuan"
                value={bookkeepingYear}
                onChange={(e) => setBookkeepingYear(e.target.value)}
                className="min-h-[38px] rounded-md border border-border-subtle bg-canvas px-3 font-mono text-xs font-semibold text-abyssal"
              >
                {availableYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>

            <span className="font-mono text-xs font-medium text-ink-muted">
              {bookkeepingRange.startKey} – {bookkeepingRange.endKey}
            </span>
          </div>

          <DailyBookkeepingSection
            lang={lang}
            todayKey={todayKey}
            startKey={bookkeepingRange.startKey}
            endKey={bookkeepingRange.endKey}
            periodLabel={bookkeepingRange.label}
            transactions={transactions}
            members={members}
            visits={visits}
            ledgerEntries={ledgerEntries}
            cashierExpenses={cashierExpenses}
            onOpenSavedReceipt={onOpenSavedReceipt}
            onViewReceiptUrl={setActiveReceiptUrl}
          />
        </div>
      ) : effectiveSection === 'ledger' ? (
        <div className="space-y-6">
          {dateRangeToolbar}
          <div className="space-y-6">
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
                    className={`min-h-[32px] rounded px-3 text-xs font-semibold ${ledgerType === 'expense' ? 'bg-abyssal text-white' : 'text-ink-muted'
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
                    className={`min-h-[32px] rounded px-3 text-xs font-semibold ${ledgerType === 'income' ? 'bg-brand-primary text-white' : 'text-ink-muted'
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
                {ledgerType === 'expense' ? (
                  <div className="sm:col-span-2 lg:col-span-4">
                    <QrisProofUpload
                      label="Foto Bukti / Nota Pengeluaran (opsional)"
                      value={ledgerReceiptWebp}
                      onChange={setLedgerReceiptWebp}
                      lang={lang}
                      maxPhotos={1}
                      idPrefix="ledger-receipt"
                      compact
                      zoomable
                    />
                  </div>
                ) : null}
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
                <div className="flex flex-wrap items-center gap-1.5">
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
                      className={`min-h-[32px] rounded px-2.5 text-xs font-semibold ${txFilter === f.id
                        ? 'bg-abyssal text-white'
                        : 'bg-canvas text-ink-muted hover:text-abyssal'
                        }`}
                    >
                      {f.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={combinedRows.length === 0}
                    onClick={() => setPrintCombinedJob({ printedAt: new Date().toISOString() })}
                    className="min-h-[32px] rounded bg-abyssal px-3 text-xs font-semibold text-white hover:bg-abyssal/90 disabled:opacity-50"
                  >
                    Cetak / PDF
                  </button>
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
                        <th className="py-3 px-4">Dicatat Oleh</th>
                        <th className="py-3 px-4 text-right">{t(lang, 'amount')}</th>
                        <th className="py-3 px-4 text-right">{t(lang, 'actions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle text-xs">
                      {(showAllLedgerRows ? combinedRows : combinedRows.slice(0, 80)).map((row) => {
                        const canDirectTxDelete = canDirectDeleteHistory(profile, row.createdAt)
                        return (
                          <tr key={`${row.kind}-${row.id}`} className="hover:bg-canvas/60">
                            <td className="py-3 px-4 font-mono text-ink-muted tabular-nums whitespace-nowrap">
                              {formatDateTime(row.createdAt)}
                            </td>
                            <td className="py-3 px-4 font-semibold text-abyssal">{row.title}</td>
                            <td className="py-3 px-4">
                              <span className="rounded bg-canvas px-2 py-0.5 text-[11px] font-semibold text-abyssal border border-border-subtle">
                                {row.category}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-ink-muted">
                              {row.recordedByName || 'Staf Costa Gym'}
                            </td>
                            <td
                              className={`py-3 px-4 text-right font-mono font-bold tabular-nums whitespace-nowrap ${row.type === 'expense'
                                ? 'text-signal-danger'
                                : 'text-signal-success'
                                }`}
                            >
                              {row.type === 'expense' ? '-' : '+'}
                              {formatRupiah(row.amount)}
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              {row.kind === 'tx' ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDeleteTxTarget({
                                      targetType: 'transaction',
                                      targetId: row.id,
                                      summary: `${row.title} (${row.category})`,
                                      amount: row.amount,
                                      recordedByName: row.recordedByName,
                                      occurredAt: row.createdAt,
                                    })
                                  }
                                  className={`min-h-[30px] rounded border px-2.5 text-[11px] font-semibold ${canDirectTxDelete
                                    ? 'border-red-200 bg-surface text-signal-danger hover:bg-red-50'
                                    : 'border-amber-300 bg-[#FEF3C7] text-[#92400E] hover:bg-amber-200'
                                    }`}
                                >
                                  {canDirectTxDelete ? t(lang, 'deleteBtn') : 'Ajukan Hapus'}
                                </button>
                              ) : (
                                <div className="inline-flex items-center gap-1.5">
                                  {row.receiptUrl ? (
                                    <button
                                      type="button"
                                      onClick={() => setActiveReceiptUrl(row.receiptUrl)}
                                      className="min-h-[30px] rounded border border-brand-border bg-brand-tint px-2.5 text-[11px] font-semibold text-brand-primary-hover"
                                    >
                                      Bukti
                                    </button>
                                  ) : null}
                                  {isOwner ? (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteLedger(row)}
                                      className="min-h-[30px] rounded border border-red-200 px-2.5 text-[11px] font-semibold text-signal-danger hover:bg-red-50"
                                    >
                                      {t(lang, 'deleteBtn')}
                                    </button>
                                  ) : !row.receiptUrl ? (
                                    <span className="text-ink-muted">-</span>
                                  ) : null}
                                </div>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                  {combinedRows.length > 80 ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle bg-canvas/60 px-4 py-3 text-xs">
                      <span className="text-ink-muted">
                        Menampilkan {showAllLedgerRows ? combinedRows.length : 80} dari{' '}
                        {combinedRows.length} catatan
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowAllLedgerRows((prev) => !prev)}
                        className="min-h-[34px] rounded border border-border-subtle bg-surface px-3 text-xs font-semibold text-abyssal hover:bg-surface-muted"
                      >
                        {showAllLedgerRows
                          ? 'Ringkas (80 Terbaru)'
                          : `Lihat Semua (${combinedRows.length})`}
                      </button>
                    </div>
                  ) : null}
                </div>
              )}
            </section>
          </div>
        </div>
      ) : effectiveSection === 'pricing' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Template Pesan Struk WhatsApp */}
          <section className="xl:col-span-12 rounded-lg border border-border-subtle bg-surface p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-abyssal">Template Pesan Struk WhatsApp</h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Ketik pesan seperti chat WA biasa, lalu klik tombol di bawah untuk menyisipkan data otomatis.
                </p>
              </div>
              {canManagePricing ? (
                <button
                  type="button"
                  onClick={() => setWaTemplateDraft(DEFAULT_WA_RECEIPT_TEMPLATE)}
                  className="min-h-[34px] rounded border border-border-subtle bg-canvas px-3 text-xs font-semibold text-abyssal hover:bg-surface-muted"
                >
                  Reset ke Bawaan
                </button>
              ) : null}
            </div>

            {waSavedMsg ? (
              <p className="rounded border border-emerald-200 bg-[#F0FDF4] px-3 py-2 text-xs font-semibold text-signal-success">
                {waSavedMsg}
              </p>
            ) : null}

            <form onSubmit={handleSaveWaTemplate} className="space-y-4">
              {canManagePricing ? (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-abyssal">
                    Klik untuk menyisipkan data otomatis ke teks:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {TEMPLATE_SNIPPETS.map((item) => (
                      <button
                        key={item.token}
                        type="button"
                        onClick={() => handleInsertSnippet(item.token)}
                        className="min-h-[32px] rounded-md border border-brand-border bg-brand-tint px-2.5 text-xs font-semibold text-brand-primary-hover hover:bg-teal-100 transition-colors"
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor={`${formId}-wa-template`}
                    className="block text-xs font-semibold text-abyssal mb-1"
                  >
                    Isi Pesan WhatsApp
                  </label>
                  <textarea
                    id={`${formId}-wa-template`}
                    ref={waTextareaRef}
                    rows={10}
                    disabled={!canManagePricing}
                    value={waTemplateInput}
                    onChange={(e) => setWaTemplateDraft(e.target.value)}
                    className="w-full rounded-md border border-border-subtle bg-surface p-3 text-xs text-abyssal leading-relaxed disabled:bg-canvas"
                  />
                </div>

                <div>
                  <p className="text-xs font-semibold text-abyssal mb-1">
                    Contoh Hasil Chat di WhatsApp
                  </p>
                  <div className="min-h-[212px] rounded-md border border-emerald-200 bg-[#F0FDF4] p-3 text-xs text-abyssal whitespace-pre-wrap leading-relaxed">
                    {waPreviewText}
                  </div>
                </div>
              </div>

              {canManagePricing ? (
                <button
                  type="submit"
                  disabled={savingWaTemplate}
                  className="w-full min-h-[44px] rounded-md bg-brand-primary px-4 text-xs font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
                >
                  {savingWaTemplate ? t(lang, 'saving') : 'Simpan Template WhatsApp'}
                </button>
              ) : (
                <p className="text-xs text-ink-muted">
                  Hanya Owner atau Staff berizin yang dapat mengubah template WhatsApp.
                </p>
              )}
            </form>
          </section>

          <section className="xl:col-span-12 rounded-lg border border-border-subtle bg-surface p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-abyssal">
                  Kategori Pengunjung &amp; Jadwal Tarif
                </h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Tarif otomatis mengikuti hari. Tambahkan override untuk hari libur atau tarif
                  khusus pada tanggal tertentu.
                </p>
              </div>
              {canManagePricing ? (
                <button
                  type="button"
                  onClick={() => setPricingConfigDraft(DEFAULT_PRICING_CONFIG)}
                  className="min-h-[34px] rounded border border-border-subtle bg-canvas px-3 text-xs font-semibold text-abyssal hover:bg-surface-muted"
                >
                  Reset ke Bawaan
                </button>
              ) : null}
            </div>

            {pricingConfigSavedMsg ? (
              <p className="rounded border border-emerald-200 bg-[#F0FDF4] px-3 py-2 text-xs font-semibold text-signal-success">
                {pricingConfigSavedMsg}
              </p>
            ) : null}

            <form onSubmit={handleSavePricingConfig} className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                    onChange={(e) => updatePricingField('member', e.target.value)}
                    className="w-full min-h-[38px] rounded border border-border-subtle bg-surface px-3 font-mono text-sm text-abyssal disabled:bg-canvas"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-abyssal">Kategori Pengunjung</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  {pricingConfig.categories.map((cat) => (
                    <div key={cat.id} className="flex items-center gap-1.5">
                      <input
                        type="text"
                        aria-label="Nama kategori"
                        disabled={!canManagePricing}
                        value={cat.name}
                        onChange={(e) => renameCategory(cat.id, e.target.value)}
                        className="w-full min-h-[38px] rounded border border-border-subtle bg-surface px-3 text-sm text-abyssal disabled:bg-canvas"
                      />
                      {canManagePricing ? (
                        <button
                          type="button"
                          onClick={() => removeCategory(cat.id)}
                          aria-label={`Hapus kategori ${cat.name}`}
                          className="min-h-[38px] min-w-[38px] rounded border border-red-200 text-sm font-bold text-signal-danger hover:bg-red-50"
                        >
                          ×
                        </button>
                      ) : null}
                    </div>
                  ))}
                  {canManagePricing ? (
                    <button
                      type="button"
                      onClick={addCategory}
                      className="min-h-[38px] rounded border border-dashed border-border-subtle px-3 text-xs font-semibold text-abyssal hover:bg-canvas"
                    >
                      + Kategori
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="space-y-3">
                <p className="text-xs font-semibold text-abyssal">Jadwal Tarif per Hari</p>
                {pricingConfig.schedules.map((schedule) => (
                  <div
                    key={schedule.id}
                    className="rounded-md border border-border-subtle bg-canvas p-3 space-y-3"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        aria-label="Nama jadwal"
                        disabled={!canManagePricing}
                        value={schedule.name}
                        onChange={(e) => updateSchedule(schedule.id, { name: e.target.value })}
                        className="w-44 min-h-[36px] rounded border border-border-subtle bg-surface px-3 text-sm font-semibold text-abyssal disabled:bg-canvas"
                      />
                      <div className="flex flex-wrap gap-1">
                        {DAY_OPTIONS.map((day) => {
                          const active = schedule.days.includes(day.value)
                          return (
                            <button
                              key={day.value}
                              type="button"
                              disabled={!canManagePricing}
                              aria-pressed={active}
                              onClick={() => toggleScheduleDay(schedule.id, day.value)}
                              className={`min-h-[32px] rounded px-2.5 text-[11px] font-semibold disabled:opacity-60 ${active
                                ? 'bg-abyssal text-white'
                                : 'bg-surface text-ink-muted border border-border-subtle'
                                }`}
                            >
                              {day.label}
                            </button>
                          )
                        })}
                      </div>
                      {canManagePricing ? (
                        <button
                          type="button"
                          onClick={() => removeSchedule(schedule.id)}
                          className="ml-auto min-h-[32px] rounded border border-red-200 px-2.5 text-[11px] font-semibold text-signal-danger hover:bg-red-50"
                        >
                          Hapus
                        </button>
                      ) : null}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                      {pricingConfig.categories.map((cat) => (
                        <div key={cat.id}>
                          <label className="block text-[11px] font-semibold text-ink-muted mb-1">
                            {cat.name} (Rp)
                          </label>
                          <input
                            type="number"
                            min={0}
                            disabled={!canManagePricing}
                            value={schedule.prices[cat.id] ?? ''}
                            onChange={(e) =>
                              updateSchedule(schedule.id, {
                                prices: {
                                  ...schedule.prices,
                                  [cat.id]: Math.max(0, Math.round(Number(e.target.value) || 0)),
                                },
                              })
                            }
                            className="w-full min-h-[36px] rounded border border-border-subtle bg-surface px-3 font-mono text-sm text-abyssal disabled:bg-canvas"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
                {canManagePricing ? (
                  <button
                    type="button"
                    onClick={addSchedule}
                    className="min-h-[36px] rounded border border-dashed border-border-subtle px-3 text-xs font-semibold text-abyssal hover:bg-canvas"
                  >
                    + Tambah Jadwal
                  </button>
                ) : null}
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-abyssal">
                  Tanggal khusus
                </p>
                {pricingConfig.overrides.length === 0 ? (
                  <p className="text-xs text-ink-muted">
                    Belum ada override. Tarif mengikuti jadwal hari secara otomatis.
                  </p>
                ) : null}
                {pricingConfig.overrides.map((override, index) => (
                  <div key={index} className="flex flex-wrap items-end gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-ink-muted mb-1">
                        Tanggal
                      </label>
                      <input
                        type="date"
                        disabled={!canManagePricing}
                        value={override.date}
                        onChange={(e) => updateOverride(index, { date: e.target.value })}
                        className="min-h-[36px] rounded border border-border-subtle bg-surface px-2.5 font-mono text-xs text-abyssal disabled:bg-canvas"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-ink-muted mb-1">
                        Pakai Jadwal
                      </label>
                      <select
                        disabled={!canManagePricing}
                        value={override.scheduleId}
                        onChange={(e) => updateOverride(index, { scheduleId: e.target.value })}
                        className="min-h-[36px] rounded border border-border-subtle bg-surface px-2.5 text-xs font-semibold text-abyssal disabled:bg-canvas"
                      >
                        {pricingConfig.schedules.map((schedule) => (
                          <option key={schedule.id} value={schedule.id}>
                            {schedule.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex-1 min-w-[150px]">
                      <label className="block text-[11px] font-semibold text-ink-muted mb-1">
                        Nama Hari / Libur
                      </label>
                      <input
                        type="text"
                        aria-label="Nama hari atau libur"
                        disabled={!canManagePricing}
                        value={override.note}
                        onChange={(e) => updateOverride(index, { note: e.target.value })}
                        placeholder="Mis. Libur Natal"
                        className="w-full min-h-[36px] rounded border border-border-subtle bg-surface px-3 text-xs text-abyssal disabled:bg-canvas"
                      />
                    </div>
                    {canManagePricing ? (
                      <button
                        type="button"
                        onClick={() => removeOverride(index)}
                        className="min-h-[36px] rounded border border-red-200 px-2.5 text-[11px] font-semibold text-signal-danger hover:bg-red-50"
                      >
                        Hapus
                      </button>
                    ) : null}
                  </div>
                ))}
                {canManagePricing ? (
                  <button
                    type="button"
                    onClick={addOverride}
                    className="min-h-[36px] rounded border border-dashed border-border-subtle px-3 text-xs font-semibold text-abyssal hover:bg-canvas"
                  >
                    + Tambah Override
                  </button>
                ) : null}
              </div>

              {canManagePricing ? (
                <button
                  type="submit"
                  disabled={savingPricingConfig}
                  className="w-full min-h-[44px] rounded-md bg-brand-primary px-4 text-xs font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
                >
                  {savingPricingConfig ? t(lang, 'saving') : 'Simpan Kategori & Jadwal'}
                </button>
              ) : (
                <p className="text-xs text-ink-muted">
                  Hanya Owner atau Staff berizin yang dapat mengubah kategori dan jadwal tarif.
                </p>
              )}
            </form>
          </section>
        </div>
      ) : (
        <StaffManagementSection currentProfile={profile} lang={lang} />
      )}

      {activeReceiptUrl ? (
        <QrisProofViewer
          src={activeReceiptUrl}
          title="Bukti Pengeluaran"
          onClose={() => setActiveReceiptUrl(null)}
        />
      ) : null}

      <DeleteOrRequestModal
        item={deleteTxTarget}
        profile={profile}
        onClose={() => setDeleteTxTarget(null)}
        onSuccess={async (msg) => {
          setActionFeedback(msg)
          await onRefresh()
        }}
      />

      {confirmDeleteLedger ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label={t(lang, 'close')}
            onClick={deletingLedger ? undefined : () => setConfirmDeleteLedger(null)}
            className="fixed inset-0 bg-abyssal/50 cursor-default"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-delete-row-title"
            className="relative z-10 w-full max-w-sm rounded-lg border border-border-subtle bg-surface p-5 shadow-xl space-y-4"
          >
            <h3 id="confirm-delete-row-title" className="text-base font-bold text-abyssal">
              Pindahkan Catatan Kas ke Tong Sampah?
            </h3>
            <p className="text-sm text-ink-muted">
              Hapus <strong className="text-abyssal">{confirmDeleteLedger.title}</strong> senilai{' '}
              <span className="font-mono font-bold text-abyssal">
                {formatRupiah(confirmDeleteLedger.amount)}
              </span>
              ?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deletingLedger}
                onClick={() => setConfirmDeleteLedger(null)}
                className="min-h-[40px] rounded-md border border-border-subtle bg-surface px-4 text-xs font-semibold text-abyssal hover:bg-surface-muted"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="button"
                disabled={deletingLedger}
                onClick={handleConfirmDeleteLedger}
                className="min-h-[40px] rounded-md bg-signal-danger px-4 text-xs font-semibold text-white disabled:opacity-60"
              >
                {deletingLedger ? t(lang, 'saving') : t(lang, 'deleteBtn')}
              </button>
            </div>
          </div>
        </div>
      ) : null}
      <TransactionHistoryPrintSheet
        open={Boolean(printCombinedJob)}
        title="Laporan Riwayat Transaksi & Kas"
        subtitle={
          txFilter === 'all'
            ? 'Semua kategori transaksi & kas'
            : txFilter === 'expense'
              ? 'Filter: Pengeluaran'
              : `Filter: ${txFilter}`
        }
        startDate={startKey}
        endDate={endKey}
        rows={printableCombinedRows}
        printedAt={printCombinedJob?.printedAt || ''}
        onAfterPrint={() => setPrintCombinedJob(null)}
      />
    </div>
  )
}
