import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { DeleteOrRequestModal } from '../components/DeleteOrRequestModal'
import { MemberDetailModal } from '../components/MemberDetailModal'
import { QrCheckInModal } from '../components/QrCheckInModal'
import { QrisProofUpload } from '../components/QrisProofUpload'
import { TransactionHistoryPrintSheet } from '../components/TransactionHistoryPrintSheet'
import { TransactionProofModal } from '../components/TransactionProofModal'
import { normalizeTransactionsForPrint } from '../utils/printHelpers'
import {
  canDirectDeleteHistory,
  canDirectDeleteMembershipTx,
  hasStaffPermission,
} from '../repositories/authRepo'
import { memberRepo } from '../repositories/memberRepo'
import {
  buildWhatsAppUrl,
  computeMembershipEndDateKey,
  daysRemaining,
  formatDate,
  formatDateTime,
  formatRupiah,
  getLocalDateKey,
} from '../utils/formatters'
import { getPublicMemberCardUrl } from '../utils/domainRouter'
import { t } from '../utils/i18n'
import { useHistoryBack } from '../utils/useHistoryBack'
import { useTodayKey } from '../utils/useTodayKey'

const THREE_MONTH_PROMO_PRICE = 400000

function getThreeMonthPromoDiscount(monthlyPrice) {
  return Math.max(0, 3 * Number(monthlyPrice || 0) - THREE_MONTH_PROMO_PRICE)
}

function buildRenewFormDefaults(member, todayKey) {
  const oldEndKey = getLocalDateKey(member.endDate)
  const defaultStart = oldEndKey > todayKey ? oldEndKey : todayKey
  return {
    months: 1,
    startDate: defaultStart,
    paymentMethod: 'Tunai',
    discount: '',
    qrisProofWebp: null,
    notes: '',
  }
}

function getInitials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'CG'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
}

function SortableTh({ label, col, sort, onSort, className = '' }) {
  const active = sort.key === col
  return (
    <th
      className={`py-3 px-4 ${className}`}
      aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
    >
      <button
        type="button"
        onClick={() => onSort(col)}
        className="inline-flex items-center gap-1 uppercase tracking-wider hover:text-abyssal"
      >
        {label}
        <span aria-hidden="true" className={`text-[10px] ${active ? 'text-abyssal' : 'opacity-40'}`}>
          {active ? (sort.dir === 'asc' ? '▲' : '▼') : '↕'}
        </span>
      </button>
    </th>
  )
}

export function MembersPage({
  lang = 'id',
  profile,
  settings,
  members = [],
  transactions = [],
  onRefresh,
  onPreviewReceipt,
  onOpenSavedReceipt,
  pendingRenewMemberId = null,
  onConsumePendingRenew,
}) {
  const formId = useId()
  const todayKey = useTodayKey()
  const prevTodayRef = useRef(todayKey)

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [sort, setSort] = useState({ key: null, dir: 'asc' })
  const [subTab, setSubTab] = useState('list')
  const [txSearch, setTxSearch] = useState('')
  const [txStartDate, setTxStartDate] = useState('')
  const [txEndDate, setTxEndDate] = useState('')
  const [printMemberTxJob, setPrintMemberTxJob] = useState(null)
  const [showAllMemberTx, setShowAllMemberTx] = useState(false)
  const [proofTransaction, setProofTransaction] = useState(null)

  const [showNewForm, setShowNewForm] = useState(false)
  const [newForm, setNewForm] = useState(() => ({
    name: '',
    phone: '',
    notes: '',
    photoWebp: null,
    isFree: false,
    months: 1,
    startDate: todayKey,
    endDate: '',
    paymentMethod: 'Tunai',
    discount: '',
    qrisProofWebp: null,
  }))
  const [savingFree, setSavingFree] = useState(false)
  const [freeError, setFreeError] = useState('')
  const freeMemberIdRef = useRef(null)

  const [showLegacyForm, setShowLegacyForm] = useState(false)
  const [legacyForm, setLegacyForm] = useState(() => ({
    name: '',
    phone: '',
    notes: '',
    startDate: todayKey,
    endDate: '',
  }))
  const [legacyError, setLegacyError] = useState('')
  const [savingLegacy, setSavingLegacy] = useState(false)

  const [renewMember, setRenewMember] = useState(null)
  const [renewFormDraft, setRenewFormDraft] = useState(null)

  const [selectedMemberId, setSelectedMemberId] = useState(null)
  const [showQrModal, setShowQrModal] = useState(false)
  const [copiedId, setCopiedId] = useState(null)

  const canEditMembers = hasStaffPermission(profile, 'edit_members')
  const monthlyPrice = settings?.memberMonthlyPrice ?? 175000
  const isFreeMember = newForm.isFree
  const isCustomDuration = newForm.months === 'custom'
  const newMemberBillableMonths = isCustomDuration ? 1 : newForm.months
  const newMemberGross = newMemberBillableMonths * monthlyPrice
  const newMemberDiscount = Math.min(newMemberGross, Number(newForm.discount) || 0)
  const newMemberEndDate =
    isFreeMember && newForm.endDate
      ? newForm.endDate
      : isCustomDuration
        ? newForm.endDate
        : computeMembershipEndDateKey(newForm.startDate, newForm.months)

  const [deleteVisitTarget, setDeleteVisitTarget] = useState(null)
  const [statusMessage, setStatusMessage] = useState('')
  const [activitySearch, setActivitySearch] = useState('')
  const [activityDate, setActivityDate] = useState('')
  const [showAllMemberVisits, setShowAllMemberVisits] = useState(false)

  useEffect(() => {
    const prevToday = prevTodayRef.current
    if (prevToday === todayKey) return
    prevTodayRef.current = todayKey
    setNewForm((prev) =>
      prev.startDate === prevToday ? { ...prev, startDate: todayKey } : prev
    )
  }, [todayKey])

  const activeRenewMember = useMemo(() => {
    const targetId = renewMember?.id || pendingRenewMemberId
    if (!targetId) return null
    return members.find((m) => m.id === targetId) || renewMember || null
  }, [renewMember, pendingRenewMemberId, members])

  const renewForm = useMemo(() => {
    if (!activeRenewMember) {
      return {
        months: 1,
        startDate: todayKey,
        paymentMethod: 'Tunai',
        qrisProofWebp: null,
        notes: '',
      }
    }
    if (renewFormDraft && renewFormDraft.memberId === activeRenewMember.id) {
      return renewFormDraft
    }
    return {
      memberId: activeRenewMember.id,
      ...buildRenewFormDefaults(activeRenewMember, todayKey),
    }
  }, [activeRenewMember, renewFormDraft, todayKey])

  const setRenewForm = useCallback(
    (updater) => {
      if (!activeRenewMember) return
      setRenewFormDraft((prev) => {
        const base =
          prev && prev.memberId === activeRenewMember.id
            ? prev
            : {
                memberId: activeRenewMember.id,
                ...buildRenewFormDefaults(activeRenewMember, todayKey),
              }
        const next = typeof updater === 'function' ? updater(base) : updater
        return { ...next, memberId: activeRenewMember.id }
      })
    },
    [activeRenewMember, todayKey]
  )

  const closeRenewModal = useCallback(() => {
    setRenewMember(null)
    setRenewFormDraft(null)
    onConsumePendingRenew?.()
  }, [onConsumePendingRenew])

  useHistoryBack(showNewForm, () => setShowNewForm(false), 'new-member')
  useHistoryBack(showLegacyForm, () => setShowLegacyForm(false), 'legacy-member')
  useHistoryBack(Boolean(activeRenewMember), closeRenewModal, 'renew-member')
  useHistoryBack(Boolean(selectedMemberId), () => setSelectedMemberId(null), 'member-detail')
  useHistoryBack(showQrModal, () => setShowQrModal(false), 'member-checkin')
  useHistoryBack(subTab === 'activity', () => setSubTab('list'), 'member-activity')
  useHistoryBack(subTab === 'transactions', () => setSubTab('list'), 'member-transactions')
  useHistoryBack(Boolean(deleteVisitTarget), () => setDeleteVisitTarget(null), 'member-visit-delete')

  const selectedMember = useMemo(
    () => members.find((m) => m.id === selectedMemberId) || null,
    [members, selectedMemberId]
  )

  useEffect(() => {
    if (!activeRenewMember) return undefined
    const onKey = (e) => {
      if (e.defaultPrevented) return
      if (e.key === 'Escape') closeRenewModal()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [activeRenewMember, closeRenewModal])

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = members.filter((m) => {
      if (statusFilter === 'active' && m.status !== 'aktif' && m.status !== 'hampir_habis') return false
      if (statusFilter === 'expiring' && m.status !== 'hampir_habis') return false
      if (statusFilter === 'expired' && m.status !== 'expired') return false
      if (statusFilter === 'belum_aktif' && m.status !== 'belum_aktif') return false
      if (statusFilter === 'free' && !m.isFree) return false
      if (!q) return true
      return (
        m.name.toLowerCase().includes(q) ||
        m.memberCode.toLowerCase().includes(q) ||
        m.phone.toLowerCase().includes(q) ||
        (m.notes || '').toLowerCase().includes(q) ||
        (m.createdByName || '').toLowerCase().includes(q)
      )
    })

    if (!sort.key) return list

    const statusRank = { belum_aktif: 0, aktif: 1, hampir_habis: 2, expired: 3 }
    const valueOf = (m) => {
      if (sort.key === 'code') return m.memberCode || ''
      if (sort.key === 'name') return (m.name || '').toLowerCase()
      if (sort.key === 'period') return Date.parse(m.startDate) || 0
      if (sort.key === 'days') return daysRemaining(m.endDate)
      if (sort.key === 'status') return statusRank[m.status] ?? 9
      return (m.createdByName || '').toLowerCase()
    }
    const direction = sort.dir === 'asc' ? 1 : -1
    return [...list].sort((a, b) => {
      const av = valueOf(a)
      const bv = valueOf(b)
      const cmp = typeof av === 'string' ? av.localeCompare(bv, 'id') : av - bv
      return cmp * direction
    })
  }, [members, search, statusFilter, sort])

  const toggleSort = (key) => {
    setSort((prev) =>
      prev.key === key ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }
    )
  }

  const allMemberVisits = useMemo(() => {
    return memberRepo.getVisitsInRangeFromList(members, '2000-01-01', todayKey).map((v) => ({
      id: `m-${v.id}`,
      rawId: v.id,
      targetType: 'member_visit',
      visitedAt: v.visitedAt,
      code: v.memberCode,
      name: v.memberName,
      detail: v.method.toUpperCase(),
      recordedByName: v.recordedByName || '',
      amount: 0,
    }))
  }, [members, todayKey])

  const filteredMemberVisits = useMemo(() => {
    const q = activitySearch.trim().toLowerCase()
    return allMemberVisits.filter((item) => {
      if (activityDate && getLocalDateKey(item.visitedAt) !== activityDate) return false
      if (!q) return true
      return (
        item.name.toLowerCase().includes(q) ||
        item.code.toLowerCase().includes(q) ||
        (item.recordedByName || '').toLowerCase().includes(q)
      )
    })
  }, [allMemberVisits, activitySearch, activityDate])

  const memberTransactions = useMemo(() => {
    return transactions.filter((tx) => tx.category === 'Membership')
  }, [transactions])

  const filteredMemberTransactions = useMemo(() => {
    const q = txSearch.trim().toLowerCase()
    const [rangeStart, rangeEnd] =
      txStartDate && txEndDate && txStartDate > txEndDate
        ? [txEndDate, txStartDate]
        : [txStartDate, txEndDate]
    return memberTransactions.filter((tx) => {
      const dateKey = getLocalDateKey(tx.createdAt)
      if (rangeStart && dateKey < rangeStart) return false
      if (rangeEnd && dateKey > rangeEnd) return false
      if (!q) return true
      const itemSummary = (tx.items || []).map((i) => i.name).join(' ').toLowerCase()
      return (
        (tx.customerName || '').toLowerCase().includes(q) ||
        (tx.receiptNo || '').toLowerCase().includes(q) ||
        (tx.recordedByName || '').toLowerCase().includes(q) ||
        itemSummary.includes(q)
      )
    })
  }, [memberTransactions, txSearch, txStartDate, txEndDate])

  const printableMemberTxRows = useMemo(
    () => normalizeTransactionsForPrint(filteredMemberTransactions),
    [filteredMemberTransactions]
  )

  const handleOpenRenew = (m) => {
    setRenewFormDraft({
      memberId: m.id,
      ...buildRenewFormDefaults(m, todayKey),
    })
    setRenewMember(m)
  }

  const handleLegacySubmit = async (e) => {
    e.preventDefault()
    setLegacyError('')
    setSavingLegacy(true)
    try {
      await memberRepo.importLegacy(legacyForm)
      setLegacyForm({ name: '', phone: '', notes: '', startDate: todayKey, endDate: '' })
      setShowLegacyForm(false)
      setStatusMessage('Member lama ditambahkan tanpa catatan transaksi.')
      await onRefresh()
    } catch (err) {
      setLegacyError(err.message || 'Gagal menambahkan member lama.')
    } finally {
      setSavingLegacy(false)
    }
  }

  const handleCreateSubmit = async (e) => {
    e.preventDefault()
    if (!newForm.name.trim() || !newForm.phone.trim()) {
      setFreeError('Nama dan nomor HP wajib diisi.')
      return
    }
    setFreeError('')

    if (isFreeMember) {
      if (savingFree) return
      if (!newMemberEndDate) {
        setFreeError('Isi masa akses kartu terlebih dahulu.')
        return
      }
      setFreeError('')
      setSavingFree(true)
      try {
        freeMemberIdRef.current ||= crypto.randomUUID()
        await memberRepo.createFree({
          memberId: freeMemberIdRef.current,
          name: newForm.name.trim(),
          phone: newForm.phone.trim(),
          notes: newForm.notes.trim(),
          photoWebp: newForm.photoWebp,
          startDate: `${newForm.startDate}T00:00:00+07:00`,
          endDate: `${newMemberEndDate}T23:59:59+07:00`,
        })
        freeMemberIdRef.current = null
        setNewForm({
          name: '',
          phone: '',
          notes: '',
          photoWebp: null,
          isFree: false,
          months: 1,
          startDate: todayKey,
          endDate: '',
          paymentMethod: 'Tunai',
          discount: '',
          qrisProofWebp: null,
        })
        setShowNewForm(false)
        setStatusMessage('Member Free ditambahkan.')
        await onRefresh()
      } catch (err) {
        setFreeError(err.message || 'Gagal menambahkan member Free.')
      } finally {
        setSavingFree(false)
      }
      return
    }

    onPreviewReceipt({
      defaultWhatsappPhone: newForm.phone,
      draftTransaction: {
        receiptNo: '',
        category: 'Membership',
        customerName: newForm.name.trim(),
        paymentMethod: newForm.paymentMethod,
        discountAmount: newMemberDiscount,
        totalAmount: newMemberGross - newMemberDiscount,
        items: [
          {
            name: `Membership Baru (${newMemberBillableMonths} Bulan)`,
            qty: newMemberBillableMonths,
            price: monthlyPrice,
          },
        ],
      },
      onConfirm: async (requestId) => {
        const res = await memberRepo.create({
          requestId,
          name: newForm.name.trim(),
          phone: newForm.phone.trim(),
          notes: newForm.notes.trim(),
          photoWebp: newForm.photoWebp,
          startDate: `${newForm.startDate}T00:00:00+07:00`,
          endDate: isCustomDuration ? `${newMemberEndDate}T23:59:59+07:00` : null,
          months: newMemberBillableMonths,
          paymentMethod: newForm.paymentMethod,
          qrisProofWebp: ['QRIS', 'Transfer'].includes(newForm.paymentMethod)
            ? newForm.qrisProofWebp
            : null,
          discountAmount: newMemberDiscount,
        })
        const today = getLocalDateKey(new Date().toISOString())
        setNewForm({
          name: '',
          phone: '',
          notes: '',
          photoWebp: null,
          isFree: false,
          months: 1,
          startDate: today,
          endDate: '',
          paymentMethod: 'Tunai',
          discount: '',
          qrisProofWebp: null,
        })
        setShowNewForm(false)
        await onRefresh()
        return {
          transaction: res.transaction,
          member: res.member,
          whatsappPhone: res.member.phone,
        }
      },
    })
  }

  const handleRenewSubmit = (e) => {
    e.preventDefault()
    if (!activeRenewMember) return
    const target = activeRenewMember
    const monthsCount = Math.max(1, Number(renewForm.months) || 1)
    const grossTotal = monthsCount * monthlyPrice
    const discountAmount = Math.min(
      grossTotal,
      Math.max(0, Math.round(Number(renewForm.discount) || 0))
    )
    const finalTotal = Math.max(0, grossTotal - discountAmount)

    onPreviewReceipt({
      defaultWhatsappPhone: target.phone,
      member: target,
      draftTransaction: {
        receiptNo: '',
        category: 'Membership',
        customerName: target.name,
        memberId: target.id,
        paymentMethod: renewForm.paymentMethod,
        discountAmount,
        totalAmount: finalTotal,
        items: [
          {
            name: `Perpanjang Membership (${monthsCount} Bulan)`,
            qty: monthsCount,
            price: monthlyPrice,
          },
        ],
      },
      onConfirm: async (requestId) => {
        const res = await memberRepo.renew({
          requestId,
          memberId: target.id,
          startDate: `${renewForm.startDate}T00:00:00+07:00`,
          months: monthsCount,
          paymentMethod: renewForm.paymentMethod,
          qrisProofWebp: ['QRIS', 'Transfer'].includes(renewForm.paymentMethod)
            ? renewForm.qrisProofWebp
            : null,
          notes: renewForm.notes,
          discountAmount,
        })
        closeRenewModal()
        await onRefresh()
        return {
          transaction: res.transaction,
          member: res.member,
          whatsappPhone: res.member.phone,
        }
      },
    })
  }

  const handleRecordVisit = async (tokenOrCode, options) => {
    const res = await memberRepo.recordVisit(tokenOrCode, options)
    if (res?.status === 'recorded') {
      await onRefresh()
    }
    return res
  }

  const handleCopyCode = async (member) => {
    try {
      await navigator.clipboard.writeText(member.memberCode)
      setCopiedId(member.id)
      setTimeout(() => setCopiedId(null), 1500)
    } catch {
      // Ignore clipboard restriction
    }
  }

  const renewPeriods = activeRenewMember
    ? Array.isArray(activeRenewMember.membershipPeriods) &&
      activeRenewMember.membershipPeriods.length > 0
      ? activeRenewMember.membershipPeriods
      : (activeRenewMember.membershipHistory || []).map((hist, idx) => ({
          id: `${hist.startDate}-${idx}`,
          actionType: hist.note?.toLowerCase().includes('perpanjang') ? 'renew' : 'new',
          months: hist.months || 1,
          startDate: hist.startDate,
          endDate: hist.endDate,
          totalAmount: 0,
          paymentMethod: '-',
          recordedByName: activeRenewMember.createdByName || '',
        }))
    : []

  return (
    <div className="space-y-5">
      {/* Sub-navigation + Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 rounded-md border border-border-subtle bg-surface p-1">
          <button
            type="button"
            onClick={() => setSubTab('list')}
            className={`min-h-[36px] rounded px-3 text-xs font-semibold ${
              subTab === 'list' ? 'bg-abyssal text-white' : 'text-ink-muted hover:text-abyssal'
            }`}
          >
            {t(lang, 'navMembers')} ({members.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('activity')}
            className={`min-h-[36px] rounded px-3 text-xs font-semibold ${
              subTab === 'activity' ? 'bg-abyssal text-white' : 'text-ink-muted hover:text-abyssal'
            }`}
          >
            {t(lang, 'gymVisitsActivityTitle')}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('transactions')}
            className={`min-h-[36px] rounded px-3 text-xs font-semibold ${
              subTab === 'transactions' ? 'bg-abyssal text-white' : 'text-ink-muted hover:text-abyssal'
            }`}
          >
            Riwayat Transaksi ({memberTransactions.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowQrModal(true)}
            className="min-h-[42px] rounded-md border border-border-subtle bg-surface px-4 text-xs font-semibold text-abyssal hover:bg-surface-muted"
          >
            {t(lang, 'scanQrCheckIn')}
          </button>
          <button
            type="button"
            onClick={() => {
              setShowLegacyForm(false)
              setShowNewForm((prev) => !prev)
            }}
            className="min-h-[42px] rounded-md bg-brand-primary px-4 text-xs font-semibold text-white hover:bg-brand-primary-hover transition-colors"
          >
            {showNewForm ? t(lang, 'cancel') : `+ ${t(lang, 'addMember')}`}
          </button>
          <button
            type="button"
            onClick={() => {
              setShowNewForm(false)
              setLegacyError('')
              setShowLegacyForm((prev) => !prev)
            }}
            className="min-h-[42px] rounded-md border border-border-subtle bg-surface px-4 text-xs font-semibold text-abyssal hover:bg-surface-muted"
          >
            {showLegacyForm ? t(lang, 'cancel') : `+ ${t(lang, 'addLegacyMember')}`}
          </button>
        </div>
      </div>

      {/* Add New Member Form */}
      {showNewForm ? (
        <section className="rounded-lg border border-border-subtle bg-surface p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-border-subtle pb-3">
            <h2 className="text-base font-bold text-abyssal">{t(lang, 'newMember')}</h2>
            <span className="font-mono text-xs font-semibold text-brand-primary-hover tabular-nums">
              {isFreeMember ? 'Gratis' : `${formatRupiah(monthlyPrice)} ${t(lang, 'perMonth')}`}
            </span>
          </div>

          <form onSubmit={handleCreateSubmit} className="space-y-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <button
                type="button"
                aria-pressed={isFreeMember}
                onClick={() => {
                  setFreeError('')
                  setNewForm((p) => ({ ...p, isFree: !p.isFree }))
                }}
                className={`min-h-11 rounded-md border px-3 text-xs font-semibold ${
                  isFreeMember
                    ? 'border-brand-primary bg-brand-primary text-white hover:bg-brand-primary-hover'
                    : 'border-border-subtle bg-surface text-abyssal hover:bg-surface-muted'
                }`}
              >
                Free · Kartu Perumahan
              </button>
              {isFreeMember ? (
                <p className="text-xs text-ink-muted">
                  Pendaftaran tanpa biaya dan tanpa transaksi. Isi masa berlaku kartu.
                </p>
              ) : null}
            </div>
            {freeError ? (
              <p role="alert" className="text-sm text-signal-danger">{freeError}</p>
            ) : null}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              <div>
                <label htmlFor={`${formId}-name`} className="block text-xs font-semibold text-abyssal mb-1">
                  {t(lang, 'fullName')}
                </label>
                <input
                  id={`${formId}-name`}
                  type="text"
                  required
                  value={newForm.name}
                  onChange={(e) => setNewForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="Nama member"
                  className="w-full min-h-[42px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
                />
              </div>

              <div>
                <label htmlFor={`${formId}-phone`} className="block text-xs font-semibold text-abyssal mb-1">
                  {t(lang, 'phone')}
                </label>
                <input
                  id={`${formId}-phone`}
                  type="tel"
                  required
                  value={newForm.phone}
                  onChange={(e) => setNewForm((p) => ({ ...p, phone: e.target.value }))}
                  placeholder="0812..."
                  className="w-full min-h-[42px] rounded-md border border-border-subtle bg-surface px-3 font-mono text-sm text-abyssal"
                />
              </div>

              <div>
                <label htmlFor={`${formId}-notes`} className="block text-xs font-semibold text-abyssal mb-1">
                  {t(lang, 'notesOptional')}
                </label>
                <input
                  id={`${formId}-notes`}
                  type="text"
                  value={newForm.notes}
                  onChange={(e) => setNewForm((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="Catatan"
                  className="w-full min-h-[42px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
                />
              </div>

              {!isFreeMember ? (
                <div>
                  <label htmlFor={`${formId}-months`} className="block text-xs font-semibold text-abyssal mb-1">
                    {t(lang, 'duration')}
                  </label>
                  <select
                    id={`${formId}-months`}
                    value={newForm.months}
                    onChange={(e) => {
                      const value = e.target.value
                      const nextMonths = value === 'custom' ? value : Number(value)
                      const promoDisc = String(getThreeMonthPromoDiscount(monthlyPrice))
                      setNewForm((p) => {
                        let nextDiscount = p.discount
                        if (nextMonths === 3) {
                          nextDiscount = promoDisc
                        } else if (p.months === 3 && String(p.discount) === promoDisc) {
                          nextDiscount = ''
                        }
                        return { ...p, months: nextMonths, discount: nextDiscount }
                      })
                    }}
                    className="w-full min-h-[42px] rounded-md border border-border-subtle bg-surface px-3 text-sm font-medium text-abyssal"
                  >
                    {[1, 2, 3, 6, 12].map((m) => (
                      <option key={m} value={m}>
                        {m} {t(lang, 'months')}
                      </option>
                    ))}
                    <option value="custom">Custom</option>
                  </select>
                  {isCustomDuration ? (
                    <p className="mt-1 text-xs text-ink-muted">Tarif 1 bulan. Diskon bisa diisi manual.</p>
                  ) : newForm.months === 3 && getThreeMonthPromoDiscount(monthlyPrice) > 0 ? (
                    <p className="mt-1 text-xs font-medium text-emerald-700">
                      Paket 3 bulan otomatis diskon menjadi {formatRupiah(THREE_MONTH_PROMO_PRICE)}.
                    </p>
                  ) : null}
                </div>
              ) : null}

              <div>
                <label htmlFor={`${formId}-start`} className="block text-xs font-semibold text-abyssal mb-1">
                  {t(lang, 'activeFrom')}
                </label>
                <input
                  id={`${formId}-start`}
                  type="date"
                  value={newForm.startDate}
                  required
                  onChange={(e) => setNewForm((p) => ({ ...p, startDate: e.target.value }))}
                  className="w-full min-h-[42px] rounded-md border border-border-subtle bg-surface px-3 font-mono text-sm text-abyssal"
                />
              </div>

              {isFreeMember || isCustomDuration ? (
                <div>
                  <label htmlFor={`${formId}-end`} className="block text-xs font-semibold text-abyssal mb-1">
                    {t(lang, 'activeUntil')}
                  </label>
                  <input
                    id={`${formId}-end`}
                    type="date"
                    value={newForm.endDate}
                    min={newForm.startDate}
                    required
                    onChange={(e) => setNewForm((p) => ({ ...p, endDate: e.target.value }))}
                    className="w-full min-w-0 min-h-[44px] rounded-md border border-border-subtle bg-surface px-3 font-mono text-sm text-abyssal"
                  />
                </div>
              ) : null}

              {!isFreeMember ? (
                <>
                  <div>
                    <label htmlFor={`${formId}-pay`} className="block text-xs font-semibold text-abyssal mb-1">
                      {t(lang, 'paymentMethod')}
                    </label>
                    <select
                      id={`${formId}-pay`}
                      value={newForm.paymentMethod}
                      onChange={(e) =>
                        setNewForm((p) => ({
                          ...p,
                          paymentMethod: e.target.value,
                          qrisProofWebp: ['QRIS', 'Transfer'].includes(e.target.value)
                            ? p.qrisProofWebp
                            : null,
                        }))
                      }
                      className="w-full min-h-[42px] rounded-md border border-border-subtle bg-surface px-3 text-sm font-medium text-abyssal"
                    >
                      <option value="Tunai">{t(lang, 'cash')}</option>
                      <option value="QRIS">QRIS</option>
                      <option value="Transfer">Transfer</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor={`${formId}-discount`} className="block text-xs font-semibold text-abyssal mb-1">
                      Diskon (Rp)
                    </label>
                    <input
                      id={`${formId}-discount`}
                      type="number"
                      min={0}
                      step={1}
                      value={newForm.discount}
                      onChange={(e) =>
                        setNewForm((p) => ({ ...p, discount: e.target.value.replace(/[^\d]/g, '') }))
                      }
                      placeholder="0"
                      className="w-full min-h-[42px] rounded-md border border-border-subtle bg-surface px-3 font-mono text-sm text-abyssal"
                    />
                  </div>
                </>
              ) : null}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <QrisProofUpload
                label={`${t(lang, 'memberPhotoOptional')} (Hanya terlihat staf)`}
                value={newForm.photoWebp}
                onChange={(webp) => setNewForm((p) => ({ ...p, photoWebp: webp }))}
                lang={lang}
                maxWidth={600}
                maxPhotos={1}
                enableCamera
                idPrefix="new-member-photo"
              />
              {!isFreeMember && ['QRIS', 'Transfer'].includes(newForm.paymentMethod) ? (
                <QrisProofUpload
                  label={t(lang, 'uploadQrisPhoto')}
                  value={newForm.qrisProofWebp}
                  onChange={(webp) => setNewForm((p) => ({ ...p, qrisProofWebp: webp }))}
                  lang={lang}
                  idPrefix="new-member-qris"
                  zoomable
                />
              ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border-subtle bg-canvas px-4 py-3">
              <div className="text-xs text-ink-muted">
                {t(lang, 'endsOn')}:{' '}
                <span className="font-mono font-semibold text-abyssal">
                  {newMemberEndDate || '-'}
                </span>
              </div>
              <div className="flex items-center gap-4">
                <div className={isFreeMember ? 'text-right text-xs font-semibold text-brand-primary-hover' : 'text-right'}>
                  {isFreeMember ? (
                    'Gratis'
                  ) : (
                    <>
                      {newMemberDiscount > 0 ? (
                        <p className="font-mono text-[11px] text-emerald-700 tabular-nums">
                          Diskon -
                          {formatRupiah(newMemberDiscount)}
                        </p>
                      ) : null}
                      <span className="font-mono text-base font-extrabold text-abyssal tabular-nums">
                        {formatRupiah(newMemberGross - newMemberDiscount)}
                      </span>
                    </>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={savingFree}
                  className="min-h-11 rounded-md bg-brand-primary px-5 text-xs font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
                >
                  {isFreeMember
                    ? savingFree
                      ? t(lang, 'saving')
                      : 'Simpan Member Free'
                    : `${t(lang, 'save')} & ${t(lang, 'receipt')}`}
                </button>
              </div>
            </div>
          </form>
        </section>
      ) : null}

      {showLegacyForm ? (
        <section className="rounded-lg border border-border-subtle bg-surface p-5 space-y-4">
          <div className="border-b border-border-subtle pb-3">
            <h2 className="text-base font-bold text-abyssal">{t(lang, 'legacyMemberTitle')}</h2>
            <p className="text-xs text-ink-muted mt-0.5">{t(lang, 'legacyMemberHint')}</p>
          </div>

          {legacyError ? (
            <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-signal-danger">
              {legacyError}
            </div>
          ) : null}

          <form onSubmit={handleLegacySubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              <div>
                <label
                  htmlFor={`${formId}-legacy-name`}
                  className="block text-xs font-semibold text-abyssal mb-1"
                >
                  {t(lang, 'fullName')}
                </label>
                <input
                  id={`${formId}-legacy-name`}
                  type="text"
                  required
                  value={legacyForm.name}
                  onChange={(e) => setLegacyForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="Nama member"
                  className="w-full min-h-[42px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
                />
              </div>
              <div>
                <label
                  htmlFor={`${formId}-legacy-phone`}
                  className="block text-xs font-semibold text-abyssal mb-1"
                >
                  {t(lang, 'phone')}
                </label>
                <input
                  id={`${formId}-legacy-phone`}
                  type="tel"
                  required
                  value={legacyForm.phone}
                  onChange={(e) => setLegacyForm((p) => ({ ...p, phone: e.target.value }))}
                  placeholder="0812..."
                  className="w-full min-h-[42px] rounded-md border border-border-subtle bg-surface px-3 font-mono text-sm text-abyssal"
                />
              </div>
              <div>
                <label
                  htmlFor={`${formId}-legacy-notes`}
                  className="block text-xs font-semibold text-abyssal mb-1"
                >
                  {t(lang, 'notesOptional')}
                </label>
                <input
                  id={`${formId}-legacy-notes`}
                  type="text"
                  value={legacyForm.notes}
                  onChange={(e) => setLegacyForm((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="Catatan"
                  className="w-full min-h-[42px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
                />
              </div>
              <div>
                <label
                  htmlFor={`${formId}-legacy-start`}
                  className="block text-xs font-semibold text-abyssal mb-1"
                >
                  {t(lang, 'activeFrom')}
                </label>
                <input
                  id={`${formId}-legacy-start`}
                  type="date"
                  required
                  value={legacyForm.startDate}
                  onChange={(e) => setLegacyForm((p) => ({ ...p, startDate: e.target.value }))}
                  className="w-full min-h-[42px] rounded-md border border-border-subtle bg-surface px-3 font-mono text-sm text-abyssal"
                />
              </div>
              <div>
                <label
                  htmlFor={`${formId}-legacy-end`}
                  className="block text-xs font-semibold text-abyssal mb-1"
                >
                  {t(lang, 'activeUntil')}
                </label>
                <input
                  id={`${formId}-legacy-end`}
                  type="date"
                  required
                  min={legacyForm.startDate}
                  value={legacyForm.endDate}
                  onChange={(e) => setLegacyForm((p) => ({ ...p, endDate: e.target.value }))}
                  className="w-full min-h-[42px] rounded-md border border-border-subtle bg-surface px-3 font-mono text-sm text-abyssal"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingLegacy}
                className="min-h-[42px] rounded-md bg-brand-primary px-4 text-xs font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
              >
                {savingLegacy ? t(lang, 'saving') : t(lang, 'save')}
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {statusMessage ? (
        <div
          role="status"
          className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-signal-success"
        >
          {statusMessage}
        </div>
      ) : null}

      {subTab === 'activity' ? (
        <section className="rounded-lg border border-border-subtle bg-surface overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-5 py-4">
            <h2 className="text-base font-bold text-abyssal">
              {t(lang, 'gymVisitsActivityTitle')} ({filteredMemberVisits.length})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                aria-label="Cari nama atau kode member"
                value={activitySearch}
                onChange={(e) => setActivitySearch(e.target.value)}
                placeholder="Cari nama atau kode member..."
                className="w-full sm:w-64 min-h-[38px] rounded-md border border-border-subtle bg-canvas px-3 text-xs text-abyssal"
              />
              <input
                type="date"
                aria-label="Filter tanggal kunjungan member"
                value={activityDate}
                onChange={(e) => setActivityDate(e.target.value)}
                className="min-h-[38px] rounded-md border border-border-subtle bg-canvas px-2.5 font-mono text-xs text-abyssal"
              />
              {activitySearch || activityDate ? (
                <button
                  type="button"
                  onClick={() => {
                    setActivitySearch('')
                    setActivityDate('')
                  }}
                  className="min-h-[38px] rounded-md border border-border-subtle bg-surface px-3 text-xs font-semibold text-ink-muted hover:text-abyssal"
                >
                  Reset
                </button>
              ) : null}
            </div>
          </div>
          {filteredMemberVisits.length === 0 ? (
            <p className="p-8 text-sm text-ink-muted text-center">{t(lang, 'noVisitsInPeriod')}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border-subtle bg-canvas text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    <th className="py-3 px-4">{t(lang, 'time')}</th>
                    <th className="py-3 px-4">{t(lang, 'code')}</th>
                    <th className="py-3 px-4">{t(lang, 'name')}</th>
                    <th className="py-3 px-4">Dicatat Oleh</th>
                    <th className="py-3 px-4 text-right">Metode</th>
                    <th className="py-3 px-4 text-right">{t(lang, 'actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle text-xs">
                  {(showAllMemberVisits
                    ? filteredMemberVisits
                    : filteredMemberVisits.slice(0, 80)
                  ).map((item) => {
                    const directDelete = canDirectDeleteHistory(profile, item.visitedAt)
                    return (
                      <tr key={item.id} className="hover:bg-canvas/60">
                        <td className="py-3 px-4 font-mono text-ink-muted tabular-nums whitespace-nowrap">
                          {formatDateTime(item.visitedAt)}
                        </td>
                        <td className="py-3 px-4 font-mono font-semibold text-abyssal">{item.code}</td>
                        <td className="py-3 px-4 font-semibold text-abyssal">{item.name}</td>
                        <td className="py-3 px-4 text-ink-muted">
                          {item.recordedByName || 'Staf Costa Gym'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-ink-muted">{item.detail}</td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteVisitTarget({
                                targetType: item.targetType,
                                targetId: item.rawId,
                                summary: `Kunjungan Member: ${item.name} (${item.code} · ${formatDateTime(item.visitedAt)})`,
                                amount: item.amount,
                                recordedByName: item.recordedByName,
                                occurredAt: item.visitedAt,
                              })
                            }
                            className={`min-h-[30px] rounded border px-2.5 text-[11px] font-semibold ${
                              directDelete
                                ? 'border-red-200 bg-surface text-signal-danger hover:bg-red-50'
                                : 'border-amber-300 bg-[#FEF3C7] text-[#92400E] hover:bg-amber-200'
                            }`}
                          >
                            {directDelete ? t(lang, 'deleteBtn') : 'Ajukan Hapus'}
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {filteredMemberVisits.length > 80 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle bg-canvas/60 px-4 py-3 text-xs">
                  <span className="text-ink-muted">
                    Menampilkan {showAllMemberVisits ? filteredMemberVisits.length : 80} dari{' '}
                    {filteredMemberVisits.length} kunjungan
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAllMemberVisits((prev) => !prev)}
                    className="min-h-[34px] rounded border border-border-subtle bg-surface px-3 text-xs font-semibold text-abyssal hover:bg-surface-muted"
                  >
                    {showAllMemberVisits
                      ? 'Ringkas (80 Terbaru)'
                      : `Lihat Semua (${filteredMemberVisits.length})`}
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </section>
      ) : subTab === 'transactions' ? (
        <section className="rounded-lg border border-border-subtle bg-surface overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-5 py-4">
            <h2 className="text-base font-bold text-abyssal">
              Riwayat Transaksi Member ({filteredMemberTransactions.length})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                aria-label="Cari transaksi member"
                value={txSearch}
                onChange={(e) => setTxSearch(e.target.value)}
                placeholder="Cari nama member, no. struk, atau staf..."
                className="w-full sm:w-56 min-h-[38px] rounded-md border border-border-subtle bg-canvas px-3 text-xs text-abyssal"
              />
              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  aria-label="Dari tanggal transaksi member"
                  value={txStartDate}
                  onChange={(e) => setTxStartDate(e.target.value)}
                  className="min-h-[38px] rounded-md border border-border-subtle bg-canvas px-2.5 font-mono text-xs text-abyssal"
                />
                <span className="text-xs text-ink-muted">–</span>
                <input
                  type="date"
                  aria-label="Sampai tanggal transaksi member"
                  value={txEndDate}
                  onChange={(e) => setTxEndDate(e.target.value)}
                  className="min-h-[38px] rounded-md border border-border-subtle bg-canvas px-2.5 font-mono text-xs text-abyssal"
                />
              </div>
              {txSearch || txStartDate || txEndDate ? (
                <button
                  type="button"
                  onClick={() => {
                    setTxSearch('')
                    setTxStartDate('')
                    setTxEndDate('')
                  }}
                  className="min-h-[38px] rounded-md border border-border-subtle bg-surface px-3 text-xs font-semibold text-ink-muted hover:text-abyssal"
                >
                  Reset
                </button>
              ) : null}
              <button
                type="button"
                disabled={filteredMemberTransactions.length === 0}
                onClick={() => setPrintMemberTxJob({ printedAt: new Date().toISOString() })}
                className="min-h-[38px] rounded-md bg-abyssal px-3 text-xs font-semibold text-white hover:bg-abyssal/90 disabled:opacity-50"
              >
                Cetak / PDF
              </button>
            </div>
          </div>

          {filteredMemberTransactions.length === 0 ? (
            <p className="p-8 text-sm text-ink-muted text-center">
              Belum ada transaksi member pada filter ini.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border-subtle bg-canvas text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    <th className="py-3 px-4">{t(lang, 'time')}</th>
                    <th className="py-3 px-4">No. Struk</th>
                    <th className="py-3 px-4">{t(lang, 'name')}</th>
                    <th className="py-3 px-4">Jenis</th>
                    <th className="py-3 px-4">{t(lang, 'paymentMethod')}</th>
                    <th className="py-3 px-4">Staf</th>
                    <th className="py-3 px-4 text-right">{t(lang, 'total')}</th>
                    <th className="py-3 px-4 text-right">{t(lang, 'actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle text-xs">
                  {(showAllMemberTx
                    ? filteredMemberTransactions
                    : filteredMemberTransactions.slice(0, 80)
                  ).map((tx) => {
                    const itemName = tx.items?.[0]?.name || 'Membership'
                    const isRenew = itemName.toLowerCase().includes('perpanjang')
                    return (
                      <tr key={tx.id} className="hover:bg-canvas/60">
                        <td className="py-3 px-4 font-mono text-ink-muted tabular-nums whitespace-nowrap">
                          {formatDateTime(tx.createdAt)}
                        </td>
                        <td className="py-3 px-4 font-mono font-semibold text-abyssal whitespace-nowrap">
                          {tx.receiptNo}
                        </td>
                        <td className="py-3 px-4 font-semibold text-abyssal">{tx.customerName}</td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-block rounded border px-2 py-0.5 text-[11px] font-semibold ${
                              isRenew
                                ? 'border-border-subtle bg-canvas text-abyssal'
                                : 'border-brand-border bg-brand-tint text-brand-primary-hover'
                            }`}
                          >
                            {isRenew ? 'Perpanjang' : 'Daftar Baru'}
                          </span>
                          <span className="ml-2 text-ink-muted">{itemName}</span>
                        </td>
                        <td className="py-3 px-4">
                          <span className="rounded border border-border-subtle bg-canvas px-2 py-0.5 font-semibold text-abyssal">
                            {tx.paymentMethod}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-ink-muted">
                          {tx.recordedByName || 'Staf Costa Gym'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-abyssal tabular-nums whitespace-nowrap">
                          <div>{formatRupiah(tx.totalAmount)}</div>
                          {Number(tx.discountAmount || 0) > 0 ? (
                            <span className="mt-1 inline-block rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                              Diskon -{formatRupiah(tx.discountAmount)}
                            </span>
                          ) : null}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {['QRIS', 'Transfer'].includes(tx.paymentMethod) ? (
                              <button
                                type="button"
                                onClick={() => setProofTransaction(tx)}
                                className="min-h-[30px] rounded border border-brand-border bg-brand-tint px-2.5 text-[11px] font-semibold text-brand-primary-hover hover:border-brand-primary"
                              >
                                {tx.qrisProofUrl ? 'Lihat Bukti' : t(lang, 'uploadProof')}
                              </button>
                            ) : null}
                            {onOpenSavedReceipt ? (
                              <button
                                type="button"
                                onClick={() => onOpenSavedReceipt(tx)}
                                className="min-h-[30px] rounded border border-border-subtle bg-surface px-2.5 text-[11px] font-semibold text-abyssal hover:bg-surface-muted"
                              >
                                {t(lang, 'receipt')}
                              </button>
                            ) : null}
                            {(() => {
                              const canDirectTx = canDirectDeleteMembershipTx(profile, tx.createdAt)
                              return (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDeleteVisitTarget({
                                      targetType: 'transaction',
                                      targetId: tx.id,
                                      summary: `${tx.receiptNo} · ${tx.customerName} (${itemName})`,
                                      amount: tx.totalAmount,
                                      recordedByName: tx.recordedByName,
                                      occurredAt: tx.createdAt,
                                      directDeleteOverride: canDirectTx,
                                      isMembershipTx: true,
                                      isNewMemberTx: !isRenew,
                                    })
                                  }
                                  className={`min-h-[30px] rounded border px-2.5 text-[11px] font-semibold ${
                                    canDirectTx
                                      ? 'border-red-200 bg-surface text-signal-danger hover:bg-red-50'
                                      : 'border-amber-300 bg-[#FEF3C7] text-[#92400E] hover:bg-amber-200'
                                  }`}
                                >
                                  {canDirectTx ? t(lang, 'deleteBtn') : 'Ajukan Hapus'}
                                </button>
                              )
                            })()}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {filteredMemberTransactions.length > 80 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle bg-canvas/60 px-4 py-3 text-xs">
                  <span className="text-ink-muted">
                    Menampilkan {showAllMemberTx ? filteredMemberTransactions.length : 80} dari{' '}
                    {filteredMemberTransactions.length} transaksi
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAllMemberTx((prev) => !prev)}
                    className="min-h-[34px] rounded border border-border-subtle bg-surface px-3 text-xs font-semibold text-abyssal hover:bg-surface-muted"
                  >
                    {showAllMemberTx
                      ? 'Ringkas (80 Terbaru)'
                      : `Lihat Semua (${filteredMemberTransactions.length})`}
                  </button>
                </div>
              ) : null}
            </div>
          )}
          {proofTransaction ? (
            <TransactionProofModal
              transaction={proofTransaction}
              lang={lang}
              onClose={() => setProofTransaction(null)}
              onRefresh={onRefresh}
            />
          ) : null}
        </section>
      ) : (
        <section className="rounded-lg border border-border-subtle bg-surface overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-5 py-4">
            <input
              type="search"
              aria-label={t(lang, 'searchMemberPlaceholder')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t(lang, 'searchMemberPlaceholder')}
              className="w-full sm:w-80 min-h-[40px] rounded-md border border-border-subtle bg-canvas px-3 text-sm text-abyssal"
            />

            <div className="flex flex-wrap items-center gap-2">
              <p className="mr-1.5 text-sm font-bold text-abyssal tabular-nums">
                {filteredMembers.length}{' '}
                <span className="font-semibold text-ink-muted">
                  {statusFilter === 'active'
                    ? 'Member aktif'
                    : statusFilter === 'belum_aktif'
                      ? 'Member belum aktif'
                      : statusFilter === 'expiring'
                        ? 'Member hampir habis'
                        : statusFilter === 'expired'
                          ? 'Member expired'
                          : statusFilter === 'free'
                            ? 'Member free'
                            : 'Total member'}
                </span>
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'active', label: t(lang, 'active') },
                  { id: 'belum_aktif', label: 'Belum Aktif' },
                  { id: 'expiring', label: t(lang, 'expiringSoon') },
                  { id: 'expired', label: t(lang, 'expired') },
                  { id: 'free', label: 'Free' },
                  { id: 'all', label: t(lang, 'all') },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    className={`min-h-[34px] rounded px-2.5 text-xs font-semibold transition-colors ${
                      statusFilter === tab.id
                        ? 'bg-abyssal text-white'
                        : 'bg-canvas text-ink-muted hover:text-abyssal'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {filteredMembers.length === 0 ? (
            <p className="p-8 text-sm text-ink-muted text-center">{t(lang, 'noMembersFound')}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border-subtle bg-canvas text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    <SortableTh label={t(lang, 'code')} col="code" sort={sort} onSort={toggleSort} />
                    <SortableTh label={t(lang, 'nameAndContact')} col="name" sort={sort} onSort={toggleSort} />
                    <SortableTh label={t(lang, 'activePeriod')} col="period" sort={sort} onSort={toggleSort} />
                    <SortableTh label={t(lang, 'remainingDays')} col="days" sort={sort} onSort={toggleSort} />
                    <SortableTh label={t(lang, 'status')} col="status" sort={sort} onSort={toggleSort} />
                    <SortableTh label="Didaftarkan Oleh" col="createdBy" sort={sort} onSort={toggleSort} />
                    <th className="py-3 px-4 text-right">{t(lang, 'actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle text-xs">
                  {filteredMembers.map((m) => {
                    const rem = daysRemaining(m.endDate)
                    const cardUrl = m.cardToken ? getPublicMemberCardUrl(m.cardToken) : ''
                    const waUrl = cardUrl
                      ? buildWhatsAppUrl(
                          m.phone,
                          `Halo ${m.name}, ini kartu digital membership Costa Gym Anda:\n${cardUrl}\n\nAktif hingga ${formatDate(m.endDate)}.`
                        )
                      : ''
                    return (
                      <tr key={m.id} className="hover:bg-canvas/60">
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleCopyCode(m)}
                            title={t(lang, 'copyLink')}
                            className="font-mono font-bold text-abyssal hover:text-brand-primary-hover"
                          >
                            {copiedId === m.id ? t(lang, 'copied') : m.memberCode}
                          </button>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            {m.photoUrl ? (
                              <img
                                src={m.photoUrl}
                                alt={m.name}
                                width={36}
                                height={36}
                                className="h-9 w-9 shrink-0 rounded object-cover border border-border-subtle"
                              />
                            ) : (
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded border border-border-subtle bg-surface-muted font-mono text-xs font-bold text-abyssal">
                                {getInitials(m.name)}
                              </div>
                            )}
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() => setSelectedMemberId(m.id)}
                                className="text-left text-sm font-bold text-abyssal hover:text-brand-primary-hover hover:underline truncate block"
                              >
                                {m.name}
                              </button>
                              <p className="font-mono text-[11px] text-ink-muted">{m.phone}</p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-mono text-ink-muted tabular-nums whitespace-nowrap">
                          {formatDate(m.startDate)} - {formatDate(m.endDate)}
                        </td>
                        <td className="py-3.5 px-4 font-mono font-semibold text-abyssal tabular-nums whitespace-nowrap">
                          {rem < 0
                            ? `Expired ${Math.abs(rem)} hari lalu`
                            : rem === 0
                              ? t(lang, 'endsToday')
                              : `${rem} ${t(lang, 'days')}`}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span
                            className={`inline-flex rounded px-2 py-0.5 text-[11px] font-bold ${
                              m.status === 'expired'
                                ? 'bg-red-50 text-[#B91C1C] border border-red-200'
                                : m.status === 'hampir_habis'
                                  ? 'bg-[#FEF3C7] text-[#92400E] border border-amber-300'
                                  : m.status === 'belum_aktif'
                                    ? 'bg-slate-100 text-slate-700 border border-slate-200'
                                    : 'bg-[#F0FDF4] text-[#15803D] border border-emerald-200'
                            }`}
                          >
                            {m.status === 'expired'
                              ? t(lang, 'expired')
                              : m.status === 'hampir_habis'
                                ? t(lang, 'expiringSoon')
                                : m.status === 'belum_aktif'
                                  ? 'Belum Aktif'
                                  : t(lang, 'active')}
                          </span>
                          {m.isFree ? (
                            <span className="ml-1.5 inline-flex rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-700">
                              Free
                            </span>
                          ) : null}
                        </td>
                        <td className="py-3.5 px-4 text-ink-muted">
                          {m.createdByName || 'Staf Costa Gym'}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedMemberId(m.id)}
                              className="min-h-[32px] rounded border border-border-subtle bg-surface px-2.5 font-semibold text-abyssal hover:bg-surface-muted"
                            >
                              {t(lang, 'card')}
                            </button>
                            {!m.isFree ? (
                              <button
                                type="button"
                                onClick={() => handleOpenRenew(m)}
                                className="min-h-[32px] rounded bg-brand-primary px-2.5 font-semibold text-white hover:bg-brand-primary-hover"
                              >
                                {t(lang, 'renew')}
                              </button>
                            ) : null}
                            {waUrl ? (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="min-h-[32px] inline-flex items-center rounded border border-emerald-200 bg-[#F0FDF4] px-2.5 font-semibold text-[#15803D] hover:bg-emerald-100"
                              >
                                WA
                              </a>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Detailed Renew Modal with Active History & Separate Period Record */}
      {activeRenewMember ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label={t(lang, 'close')}
            onClick={closeRenewModal}
            className="fixed inset-0 bg-abyssal/50 cursor-default"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="renew-member-title"
            className="relative z-10 w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-lg border border-border-subtle bg-surface p-5 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <div>
                <h3 id="renew-member-title" className="text-base font-bold text-abyssal">
                  {t(lang, 'renewMember')}
                </h3>
                <p className="text-xs text-ink-muted">
                  {activeRenewMember.name} ·{' '}
                  <span className="font-mono font-semibold">{activeRenewMember.memberCode}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={closeRenewModal}
                aria-label={t(lang, 'close')}
                className="min-h-[34px] min-w-[34px] rounded border border-border-subtle text-sm font-bold text-ink-muted"
              >
                ×
              </button>
            </div>

            {/* Current status + Detailed Separate Periods Audit */}
            <div className="rounded-md border border-border-subtle bg-canvas p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs">
                  <span className="text-ink-muted">Masa Aktif Terkini: </span>
                  <span className="font-mono font-bold text-abyssal">
                    {formatDate(activeRenewMember.startDate)} -{' '}
                    {formatDate(activeRenewMember.endDate)}
                  </span>
                </div>
                <span
                  className={`rounded px-2 py-0.5 text-[11px] font-bold ${
                    activeRenewMember.status === 'expired'
                      ? 'bg-red-50 text-[#B91C1C] border border-red-200'
                      : activeRenewMember.status === 'hampir_habis'
                        ? 'bg-[#FEF3C7] text-[#92400E] border border-amber-300'
                      : 'bg-[#F0FDF4] text-[#15803D] border border-emerald-200'
                  }`}
                >
                  {activeRenewMember.status === 'expired'
                    ? t(lang, 'expired')
                    : activeRenewMember.status === 'hampir_habis'
                      ? t(lang, 'expiringSoon')
                      : activeRenewMember.status === 'belum_aktif' ? 'Belum Aktif' : t(lang, 'active')}
                </span>
              </div>

              <div className="border-t border-border-subtle pt-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-ink-muted mb-1.5">
                  Riwayat Aktif Tersimpan ({renewPeriods.length} Catatan Terpisah)
                </p>
                <ul className="max-h-36 overflow-y-auto divide-y divide-border-subtle rounded border border-border-subtle bg-white text-xs">
                  {renewPeriods.map((period) => (
                    <li key={period.id} className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold text-abyssal">
                          {period.actionType === 'renew'
                            ? 'Perpanjangan'
                            : period.actionType === 'correction'
                              ? 'Koreksi'
                              : 'Pendaftaran Baru'}{' '}
                          ({period.months} bln)
                        </span>
                        <span className="block text-[11px] text-ink-muted">
                          Dicatat: {period.recordedByName || 'Staf Costa Gym'}
                          {period.totalAmount > 0 ? ` · ${formatRupiah(period.totalAmount)} (${period.paymentMethod})` : ''}
                        </span>
                      </div>
                      <span className="font-mono text-ink-muted tabular-nums">
                        {formatDate(period.startDate)} - {formatDate(period.endDate)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <form onSubmit={handleRenewSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor={`${formId}-rmonths`} className="block text-xs font-semibold text-abyssal mb-1">
                    {t(lang, 'renewDuration')}
                  </label>
                  <select
                    id={`${formId}-rmonths`}
                    value={renewForm.months}
                    onChange={(e) => {
                      const nextMonths = Number(e.target.value)
                      const promoDisc = String(getThreeMonthPromoDiscount(monthlyPrice))
                      setRenewForm((p) => {
                        let nextDiscount = p.discount
                        if (nextMonths === 3) {
                          nextDiscount = promoDisc
                        } else if (p.months === 3 && String(p.discount) === promoDisc) {
                          nextDiscount = ''
                        }
                        return { ...p, months: nextMonths, discount: nextDiscount }
                      })
                    }}
                    className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
                  >
                    {[1, 2, 3, 6, 12].map((m) => (
                      <option key={m} value={m}>
                        {m} {t(lang, 'months')}
                      </option>
                    ))}
                  </select>
                  {renewForm.months === 3 && getThreeMonthPromoDiscount(monthlyPrice) > 0 ? (
                    <p className="mt-1 text-[11px] font-medium text-emerald-700">
                      Otomatis diskon jadi {formatRupiah(THREE_MONTH_PROMO_PRICE)}.
                    </p>
                  ) : null}
                </div>

                <div>
                  <label htmlFor={`${formId}-rstart`} className="block text-xs font-semibold text-abyssal mb-1">
                    Mulai Periode Baru
                  </label>
                  <input
                    id={`${formId}-rstart`}
                    type="date"
                    value={renewForm.startDate}
                    required
                    min={getLocalDateKey(activeRenewMember.endDate)}
                    onChange={(e) => setRenewForm((p) => ({ ...p, startDate: e.target.value }))}
                    className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 font-mono text-sm text-abyssal"
                  />
                </div>

                <div>
                  <label htmlFor={`${formId}-rpay`} className="block text-xs font-semibold text-abyssal mb-1">
                    {t(lang, 'paymentMethod')}
                  </label>
                  <select
                    id={`${formId}-rpay`}
                    value={renewForm.paymentMethod}
                    onChange={(e) =>
                      setRenewForm((p) => ({
                        ...p,
                        paymentMethod: e.target.value,
                        qrisProofWebp: ['QRIS', 'Transfer'].includes(e.target.value)
                          ? p.qrisProofWebp
                          : null,
                      }))
                    }
                    className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
                  >
                    <option value="Tunai">{t(lang, 'cash')}</option>
                    <option value="QRIS">QRIS</option>
                    <option value="Transfer">Transfer</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor={`${formId}-rdiscount`} className="block text-xs font-semibold text-abyssal mb-1">
                  Diskon (Rp)
                </label>
                <input
                  id={`${formId}-rdiscount`}
                  type="number"
                  min={0}
                  step={1}
                  value={renewForm.discount}
                  onChange={(e) =>
                    setRenewForm((p) => ({
                      ...p,
                      discount: e.target.value.replace(/[^\d]/g, ''),
                    }))
                  }
                  placeholder="0"
                  className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 font-mono text-sm text-abyssal"
                />
              </div>

              <div>
                <label htmlFor={`${formId}-rnotes`} className="block text-xs font-semibold text-abyssal mb-1">
                  Catatan Perpanjangan (Opsional)
                </label>
                <input
                  id={`${formId}-rnotes`}
                  type="text"
                  value={renewForm.notes}
                  onChange={(e) => setRenewForm((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="Contoh: Perpanjang paket 3 bulan promo / reguler"
                  className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
                />
              </div>

              {['QRIS', 'Transfer'].includes(renewForm.paymentMethod) ? (
                <QrisProofUpload
                  label={t(lang, 'uploadQrisPhoto')}
                  value={renewForm.qrisProofWebp}
                  onChange={(webp) => setRenewForm((p) => ({ ...p, qrisProofWebp: webp }))}
                  lang={lang}
                  idPrefix="renew-qris"
                  zoomable
                />
              ) : null}

              <div className="rounded-md border border-brand-border bg-brand-tint px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-bold text-brand-primary-hover">
                    Disimpan sebagai Data Periode Baru Terpisah:
                  </p>
                  <p className="font-mono text-abyssal mt-0.5">
                    {formatDate(renewForm.startDate)} -{' '}
                    {formatDate(
                      computeMembershipEndDateKey(renewForm.startDate, renewForm.months)
                    )}{' '}
                    ({renewForm.months} Bulan)
                  </p>
                </div>
                <div className="text-right">
                  {Number(renewForm.discount || 0) > 0 ? (
                    <p className="font-mono text-[11px] text-emerald-700 tabular-nums">
                      Diskon -
                      {formatRupiah(
                        Math.min(renewForm.months * monthlyPrice, Number(renewForm.discount) || 0)
                      )}
                    </p>
                  ) : null}
                  <span className="font-mono text-base font-extrabold text-abyssal tabular-nums">
                    {formatRupiah(
                      Math.max(
                        0,
                        renewForm.months * monthlyPrice -
                          Math.min(renewForm.months * monthlyPrice, Number(renewForm.discount) || 0)
                      )
                    )}
                  </span>
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={closeRenewModal}
                  className="min-h-[40px] rounded-md border border-border-subtle px-4 text-xs font-semibold text-abyssal"
                >
                  {t(lang, 'cancel')}
                </button>
                <button
                  type="submit"
                  className="min-h-[40px] rounded-md bg-brand-primary px-4 text-xs font-semibold text-white hover:bg-brand-primary-hover"
                >
                  {t(lang, 'renew')} &amp; {t(lang, 'receipt')}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {selectedMember ? (
        <MemberDetailModal
          key={selectedMember.id}
          member={selectedMember}
          lang={lang}
          canEditMembers={canEditMembers}
          onClose={() => setSelectedMemberId(null)}
          onRenew={(m) => {
            setSelectedMemberId(null)
            handleOpenRenew(m)
          }}
          onUpdatePhoto={async (id, webp) => {
            await memberRepo.updatePhoto(id, webp)
            await onRefresh()
          }}
          onUpdateMember={async (id, payload) => {
            await memberRepo.updateDetails(id, payload)
            await onRefresh()
          }}
          onUpdatePhone={async (id, phone) => {
            await memberRepo.updatePhone(id, phone)
            await onRefresh()
          }}
          onCorrectPeriod={async (id, payload) => {
            await memberRepo.updateAccessPeriod({ memberId: id, ...payload })
            await onRefresh()
          }}
          onDeleteMember={async (id) => {
            await memberRepo.deleteMember(id)
            await onRefresh()
          }}
          onDeletePeriod={async (payload) => {
            await memberRepo.deleteMembershipPeriod(payload)
            await onRefresh()
          }}
          onRecordVisit={handleRecordVisit}
        />
      ) : null}

      {showQrModal ? (
        <QrCheckInModal
          members={members}
          lang={lang}
          onClose={() => setShowQrModal(false)}
          onRecordVisit={handleRecordVisit}
        />
      ) : null}

      <DeleteOrRequestModal
        item={deleteVisitTarget}
        profile={profile}
        onClose={() => setDeleteVisitTarget(null)}
        onSuccess={async (msg) => {
          setStatusMessage(msg)
          await onRefresh()
        }}
      />

      <TransactionHistoryPrintSheet
        open={Boolean(printMemberTxJob)}
        title="Laporan Riwayat Transaksi Member"
        subtitle={txSearch.trim() ? `Pencarian: "${txSearch.trim()}"` : 'Daftar Baru & Perpanjangan Membership'}
        startDate={txStartDate && txEndDate && txStartDate > txEndDate ? txEndDate : txStartDate}
        endDate={txStartDate && txEndDate && txStartDate > txEndDate ? txStartDate : txEndDate}
        rows={printableMemberTxRows}
        printedAt={printMemberTxJob?.printedAt || ''}
        onAfterPrint={() => setPrintMemberTxJob(null)}
      />
    </div>
  )
}
