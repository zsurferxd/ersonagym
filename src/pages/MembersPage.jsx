import { useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  ImagePlus,
  MessageCircle,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react'
import MemberDetailModal from '../components/MemberDetailModal'
import QrCheckInModal from '../components/QrCheckInModal'
import QrisProofUpload from '../components/QrisProofUpload'
import {
  buildWhatsAppUrl,
  daysRemaining,
  formatDate,
  formatDateTime,
  formatRupiah,
} from '../utils/formatters'
import { t } from '../utils/i18n'
import { convertImageToWebP } from '../utils/imageConverter'

const STATUS_FILTERS = [
  { id: 'aktif', labelKey: 'active' },
  { id: 'hampir_habis', labelKey: 'expiringSoon' },
  { id: 'expired', labelKey: 'expired' },
  { id: 'all', labelKey: 'all' },
]

const DURATION_OPTIONS = [1, 2, 3, 6, 12]
const PAYMENT_METHODS = ['Tunai', 'QRIS', 'Transfer']

function toDateInputValue(date) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function addMonthsToDateInput(startStr, months) {
  const base = startStr ? new Date(startStr) : new Date()
  base.setMonth(base.getMonth() + months)
  return toDateInputValue(base)
}

export default function MembersPage({
  lang = 'id',
  members,
  expiringMembers,
  memberMonthlyPrice,
  onCreateMember,
  onRenewMember,
  onUpdateMemberPhoto,
  onRecordVisit,
}) {
  // Default filter: Member Aktif
  const [filter, setFilter] = useState('aktif')
  const [query, setQuery] = useState('')
  const [sortBy, setSortBy] = useState('memberCode')
  const [sortDir, setSortDir] = useState('asc')
  const [showAddForm, setShowAddForm] = useState(false)
  const [showQrModal, setShowQrModal] = useState(false)
  const [showVisitLog, setShowVisitLog] = useState(true)
  const [detailMemberId, setDetailMemberId] = useState(null)

  const recentMemberVisits = useMemo(() => {
    return members
      .flatMap((m) =>
        (m.visitHistory || []).map((v) => ({
          ...v,
          memberId: m.id,
          memberCode: m.memberCode,
          memberName: m.name,
        }))
      )
      .sort((a, b) => new Date(b.visitedAt) - new Date(a.visitedAt))
      .slice(0, 20)
  }, [members])

  // New member state
  const todayStr = toDateInputValue(new Date())
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [notes, setNotes] = useState('')
  const [photoWebp, setPhotoWebp] = useState(null)
  const [startDate, setStartDate] = useState(todayStr)
  const [months, setMonths] = useState(1)
  const [endDate, setEndDate] = useState(() => addMonthsToDateInput(todayStr, 1))
  const [paymentMethod, setPaymentMethod] = useState('QRIS')
  const [qrisProofWebp, setQrisProofWebp] = useState(null)

  // Renew state
  const [renewTarget, setRenewTarget] = useState(null)
  const [renewStartDate, setRenewStartDate] = useState(todayStr)
  const [renewMonths, setRenewMonths] = useState(1)
  const [renewEndDate, setRenewEndDate] = useState(() => addMonthsToDateInput(todayStr, 1))
  const [renewPayment, setRenewPayment] = useState('QRIS')
  const [renewQrisProof, setRenewQrisProof] = useState(null)

  const counts = useMemo(() => {
    return {
      all: members.length,
      aktif: members.filter((m) => m.status === 'aktif').length,
      hampir_habis: members.filter((m) => m.status === 'hampir_habis').length,
      expired: members.filter((m) => m.status === 'expired').length,
    }
  }, [members])

  const detailMember = useMemo(
    () => members.find((m) => m.id === detailMemberId) || null,
    [members, detailMemberId]
  )

  const toggleSort = (field) => {
    if (sortBy === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortBy(field)
      setSortDir('asc')
    }
  }

  const filteredAndSortedMembers = useMemo(() => {
    const q = query.trim().toLowerCase()
    const filtered = members.filter((m) => {
      const matchesFilter = filter === 'all' || m.status === filter
      const matchesQuery =
        !q ||
        m.name.toLowerCase().includes(q) ||
        m.phone.toLowerCase().includes(q) ||
        m.memberCode.toLowerCase().includes(q) ||
        (m.notes || '').toLowerCase().includes(q)
      return matchesFilter && matchesQuery
    })

    const dir = sortDir === 'asc' ? 1 : -1
    return [...filtered].sort((a, b) => {
      if (sortBy === 'daysLeft') {
        return (daysRemaining(a.endDate) - daysRemaining(b.endDate)) * dir
      }
      if (sortBy === 'name') {
        return a.name.localeCompare(b.name) * dir
      }
      if (sortBy === 'endDate') {
        return (new Date(a.endDate) - new Date(b.endDate)) * dir
      }
      if (sortBy === 'status') {
        return a.status.localeCompare(b.status) * dir
      }
      if (sortBy === 'lastVisit') {
        const aTime = a.lastVisitAt ? new Date(a.lastVisitAt).getTime() : 0
        const bTime = b.lastVisitAt ? new Date(b.lastVisitAt).getTime() : 0
        return (aTime - bTime) * dir
      }
      return a.memberCode.localeCompare(b.memberCode) * dir
    })
  }, [members, filter, query, sortBy, sortDir])

  const handleStartDateChange = (val) => {
    setStartDate(val)
    setEndDate(addMonthsToDateInput(val, months))
  }

  const handleMonthsChange = (m) => {
    setMonths(m)
    setEndDate(addMonthsToDateInput(startDate, m))
  }

  const handlePhotoSelect = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    const webp = await convertImageToWebP(file, 600, 0.85)
    setPhotoWebp(webp)
  }

  const handleCreateSubmit = (e) => {
    e.preventDefault()
    if (!name.trim() || !phone.trim()) return
    onCreateMember(
      {
        name,
        phone,
        notes,
        photoWebp,
        startDate,
        endDate,
        months,
        paymentMethod,
        qrisProofWebp: paymentMethod === 'QRIS' ? qrisProofWebp : null,
      },
      () => {
        setName('')
        setPhone('')
        setNotes('')
        setPhotoWebp(null)
        setMonths(1)
        setStartDate(todayStr)
        setEndDate(addMonthsToDateInput(todayStr, 1))
        setQrisProofWebp(null)
        setShowAddForm(false)
      }
    )
  }

  const openRenewModal = (e, member) => {
    e.stopPropagation()
    const currentEnd = new Date(member.endDate)
    const now = new Date()
    const base = currentEnd > now ? toDateInputValue(currentEnd) : todayStr
    setRenewTarget(member)
    setRenewStartDate(base)
    setRenewMonths(1)
    setRenewEndDate(addMonthsToDateInput(base, 1))
    setRenewPayment('QRIS')
    setRenewQrisProof(null)
  }

  const handleRenewSubmit = (e) => {
    e.preventDefault()
    if (!renewTarget) return
    onRenewMember(
      {
        memberId: renewTarget.id,
        startDate: renewStartDate,
        endDate: renewEndDate,
        months: renewMonths,
        paymentMethod: renewPayment,
        qrisProofWebp: renewPayment === 'QRIS' ? renewQrisProof : null,
      },
      () => {
        setRenewTarget(null)
      }
    )
  }

  const renderStatusBadge = (status) => {
    if (status === 'expired') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50/70 px-2.5 py-1 text-xs font-medium text-red-800">
          <span className="h-1.5 w-1.5 rounded-full bg-[#B91C1C]" aria-hidden="true" />
          {t(lang, 'expired')}
        </span>
      )
    }
    if (status === 'hampir_habis') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-md border border-[#F3D9C4] bg-[#FFF7ED] px-2.5 py-1 text-xs font-medium text-[#A84805]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#D06512]" aria-hidden="true" />
          {t(lang, 'expiringSoon')}
        </span>
      )
    }
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-[#E4E4E7] bg-white px-2.5 py-1 text-xs font-medium text-[#121512]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#15803D]" aria-hidden="true" />
        {t(lang, 'active')}
      </span>
    )
  }

  const renderDaysLeft = (endDateIso) => {
    const left = daysRemaining(endDateIso)
    if (left < 0) {
      return (
        <span className="text-xs font-medium text-red-800 tabular-nums">
          {Math.abs(left)} {lang === 'en' ? 'days ago' : 'hari lalu'}
        </span>
      )
    }
    if (left === 0) {
      return <span className="text-xs font-semibold text-[#A84805]">{t(lang, 'today')}</span>
    }
    return (
      <span
        className={`text-xs font-semibold tabular-nums ${
          left <= 7 ? 'text-[#A84805]' : 'text-[#121512]'
        }`}
      >
        {left} {t(lang, 'days')}
      </span>
    )
  }

  const renderSortIcon = (field) => {
    if (sortBy !== field) return <ArrowUpDown className="h-3.5 w-3.5 opacity-50" aria-hidden="true" />
    return sortDir === 'asc' ? (
      <ArrowUp className="h-3.5 w-3.5 text-[#A84805]" aria-hidden="true" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-[#A84805]" aria-hidden="true" />
    )
  }

  return (
    <div className="space-y-5">
      {/* Member Hampir Habis (<= 7 Hari) - dapat diakses Owner & Kasir */}
      {expiringMembers.length > 0 && (
        <section className="rounded-xl border border-[#F3D9C4] bg-[#FFF7ED]/50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#121512]">
              {t(lang, 'expiringMembers')}
            </h2>
            <span className="rounded-md border border-[#F3D9C4] bg-white px-2.5 py-0.5 text-xs font-semibold text-[#A84805] tabular-nums">
              {expiringMembers.length}
            </span>
          </div>

          <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {expiringMembers.map((member) => {
              const left = daysRemaining(member.endDate)
              const waMsg = `Halo ${member.name}, kami dari Ersona Gym menginformasikan masa aktif member Anda akan berakhir dalam ${left} hari (${formatDate(member.endDate)}). Yuk perpanjang di resepsionis agar latihan tetap lancar.`
              return (
                <div
                  key={member.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[#E4E4E7] bg-white p-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#121512]">
                      {member.name}
                    </p>
                    <p className="text-xs text-[#52525B] tabular-nums">
                      {t(lang, 'daysLeft')}{' '}
                      <span className="font-semibold text-[#A84805]">
                        {left === 0 ? t(lang, 'today') : `${left} ${t(lang, 'days')}`}
                      </span>
                    </p>
                  </div>
                  <a
                    href={buildWhatsAppUrl(member.phone, waMsg)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg bg-[#A84805] px-3 text-xs font-semibold text-white hover:bg-[#8C3B03]"
                  >
                    <MessageCircle className="h-4 w-4" aria-hidden="true" />
                    <span>WA</span>
                  </a>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {/* Search, Filter Tabs, Add Button */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#E4E4E7] bg-white p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#71717A]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t(lang, 'searchMemberPlaceholder')}
              aria-label={t(lang, 'searchMemberPlaceholder')}
              className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] bg-[#FBFBFA] pr-3 pl-10 text-sm text-[#121512] placeholder:text-[#71717A] focus:border-[#A84805] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setShowQrModal(true)}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg border border-[#E4E4E7] bg-white px-4 text-sm font-semibold text-[#121512] hover:bg-[#F4F4F5] sm:flex-none"
            >
              <UserCheck className="h-4 w-4 text-[#A84805]" aria-hidden="true" />
              <span>{t(lang, 'scanQrCheckIn')}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowAddForm((prev) => !prev)}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg bg-[#A84805] px-4 text-sm font-semibold text-white hover:bg-[#8C3B03] sm:flex-none"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{t(lang, 'addMember')}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter status member">
            {STATUS_FILTERS.map((tab) => {
              const active = filter === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(tab.id)}
                  className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-3.5 text-xs font-semibold transition-colors ${
                    active
                      ? 'border-[#121512] bg-[#121512] text-white'
                      : 'border-[#E4E4E7] bg-white text-[#52525B] hover:bg-[#F4F4F5] hover:text-[#121512]'
                  }`}
                >
                  <span>{t(lang, tab.labelKey)}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[11px] tabular-nums ${
                      active ? 'bg-white/15 text-white' : 'bg-[#F4F4F5] text-[#121512]'
                    }`}
                  >
                    {counts[tab.id]}
                  </span>
                </button>
              )
            })}
          </div>

          <button
            type="button"
            onClick={() => toggleSort('daysLeft')}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-[#FBFBFA] px-3 text-xs font-semibold text-[#121512] hover:bg-[#F4F4F5] md:hidden"
          >
            <span>{t(lang, 'sortDaysLeft')}</span>
            {renderSortIcon('daysLeft')}
          </button>
        </div>
      </div>

      {/* Form Tambah Member Baru */}
      {showAddForm && (
        <section className="rounded-xl border border-[#E4E4E7] bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-[#A84805]" aria-hidden="true" />
              <h2 className="text-base font-semibold text-[#121512]">
                {t(lang, 'newMember')} ({formatRupiah(memberMonthlyPrice)} {t(lang, 'perMonth')})
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              aria-label={t(lang, 'close')}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#52525B] hover:bg-[#F4F4F5]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          <form onSubmit={handleCreateSubmit} className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label htmlFor="new-member-name" className="mb-1 block text-xs font-medium text-[#52525B]">
                {t(lang, 'fullName')}
              </label>
              <input
                id="new-member-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Nama member"
                className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] px-3 text-sm text-[#121512]"
              />
            </div>

            <div>
              <label htmlFor="new-member-phone" className="mb-1 block text-xs font-medium text-[#52525B]">
                {t(lang, 'phone')}
              </label>
              <input
                id="new-member-phone"
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="081200000123"
                className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] px-3 text-sm text-[#121512]"
              />
            </div>

            <div>
              <label htmlFor="new-member-notes" className="mb-1 block text-xs font-medium text-[#52525B]">
                {t(lang, 'notesOptional')}
              </label>
              <input
                id="new-member-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Mis. Jadwal latihan pagi"
                className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] px-3 text-sm text-[#121512]"
              />
            </div>

            <div>
              <label htmlFor="new-member-months" className="mb-1 block text-xs font-medium text-[#52525B]">
                {t(lang, 'duration')}
              </label>
              <select
                id="new-member-months"
                value={months}
                onChange={(e) => handleMonthsChange(Number(e.target.value))}
                className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] bg-white px-3 text-sm text-[#121512]"
              >
                {DURATION_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {m} {t(lang, 'months')} ({formatRupiah(m * memberMonthlyPrice)})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="new-member-start" className="mb-1 block text-xs font-medium text-[#52525B]">
                {t(lang, 'activeFrom')}
              </label>
              <input
                id="new-member-start"
                type="date"
                required
                value={startDate}
                onChange={(e) => handleStartDateChange(e.target.value)}
                className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] px-3 text-sm text-[#121512] tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="new-member-end" className="mb-1 block text-xs font-medium text-[#52525B]">
                {t(lang, 'endsOn')}
              </label>
              <input
                id="new-member-end"
                type="date"
                required
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] px-3 text-sm text-[#121512] tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="new-member-payment" className="mb-1 block text-xs font-medium text-[#52525B]">
                {t(lang, 'paymentMethod')}
              </label>
              <select
                id="new-member-payment"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] bg-white px-3 text-sm text-[#121512]"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm} value={pm}>
                    {pm}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <span className="mb-1 block text-xs font-medium text-[#52525B]">
                {t(lang, 'memberPhotoOptional')}
              </span>
              <label className="flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-[#D4D4D8] bg-[#FBFBFA] px-3 text-xs font-medium text-[#52525B] hover:border-[#A84805] hover:text-[#121512]">
                <ImagePlus className="h-4 w-4 text-[#A84805]" aria-hidden="true" />
                <span>{photoWebp ? t(lang, 'photoSelected') : t(lang, 'uploadMemberPhoto')}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoSelect}
                  className="sr-only"
                />
              </label>
            </div>

            {paymentMethod === 'QRIS' && (
              <div className="sm:col-span-2 lg:col-span-1">
                <QrisProofUpload
                  inputId="new-member-qris"
                  value={qrisProofWebp}
                  onChange={setQrisProofWebp}
                />
              </div>
            )}

            <div className="flex items-center justify-end gap-2 sm:col-span-2 lg:col-span-3">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#E4E4E7] bg-white px-4 text-sm font-semibold text-[#121512] hover:bg-[#F4F4F5]"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="submit"
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-[#A84805] px-5 text-sm font-semibold text-white hover:bg-[#8C3B03]"
              >
                {t(lang, 'save')}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Daftar Member Terstruktur */}
      <section className="rounded-xl border border-[#E4E4E7] bg-white">
        {filteredAndSortedMembers.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#52525B]">
            {t(lang, 'noMembersFound')}
          </div>
        ) : (
          <>
            {/* Mobile view */}
            <div className="divide-y divide-[#E4E4E7] md:hidden">
              {filteredAndSortedMembers.map((member) => (
                <div
                  key={member.id}
                  onClick={() => setDetailMemberId(member.id)}
                  className="cursor-pointer space-y-3 p-4 hover:bg-[#FBFBFA]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-mono text-xs text-[#52525B]">{member.memberCode}</p>
                      <p className="text-sm font-bold text-[#121512]">{member.name}</p>
                      <p className="text-xs text-[#52525B] tabular-nums">{member.phone}</p>
                    </div>
                    {renderStatusBadge(member.status)}
                  </div>
                  {member.notes && (
                    <p className="rounded bg-[#FBFBFA] px-2.5 py-1.5 text-xs text-[#52525B]">
                      {member.notes}
                    </p>
                  )}
                  <div className="flex items-center justify-between text-xs text-[#52525B]">
                    <span className="tabular-nums">
                      {formatDate(member.startDate)} - {formatDate(member.endDate)}
                    </span>
                    {renderDaysLeft(member.endDate)}
                  </div>
                  <div className="flex items-center justify-between rounded bg-[#FBFBFA] px-2.5 py-1.5 text-xs text-[#52525B]">
                    <span>{t(lang, 'lastVisit')}</span>
                    <span className="font-medium text-[#121512] tabular-nums">
                      {member.lastVisitAt
                        ? `${formatDateTime(member.lastVisitAt)} (${member.visitHistory?.length || 0}x)`
                        : t(lang, 'noVisitsYet')}
                    </span>
                  </div>
                  <div className="flex gap-2" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={(e) => openRenewModal(e, member)}
                      className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#A84805] px-3 text-xs font-semibold text-white hover:bg-[#8C3B03]"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      {t(lang, 'renew')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDetailMemberId(member.id)}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-3 text-xs font-semibold text-[#121512] hover:bg-[#F4F4F5]"
                    >
                      <QrCode className="h-3.5 w-3.5 text-[#A84805]" aria-hidden="true" />
                      {t(lang, 'card')}
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E4E4E7] bg-[#FBFBFA] text-xs font-semibold text-[#52525B]">
                    <th className="px-5 py-3">
                      <button
                        type="button"
                        onClick={() => toggleSort('memberCode')}
                        className="inline-flex min-h-[44px] items-center gap-1 font-semibold hover:text-[#121512]"
                      >
                        <span>{t(lang, 'code')}</span>
                        {renderSortIcon('memberCode')}
                      </button>
                    </th>
                    <th className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => toggleSort('name')}
                        className="inline-flex min-h-[44px] items-center gap-1 font-semibold hover:text-[#121512]"
                      >
                        <span>{t(lang, 'nameAndContact')}</span>
                        {renderSortIcon('name')}
                      </button>
                    </th>
                    <th className="px-4 py-3">{t(lang, 'notes')}</th>
                    <th className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => toggleSort('endDate')}
                        className="inline-flex min-h-[44px] items-center gap-1 font-semibold hover:text-[#121512]"
                      >
                        <span>{t(lang, 'activePeriod')}</span>
                        {renderSortIcon('endDate')}
                      </button>
                    </th>
                    <th className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => toggleSort('daysLeft')}
                        className="inline-flex min-h-[44px] items-center gap-1 font-semibold hover:text-[#121512]"
                      >
                        <span>{t(lang, 'remainingDays')}</span>
                        {renderSortIcon('daysLeft')}
                      </button>
                    </th>
                    <th className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => toggleSort('lastVisit')}
                        className="inline-flex min-h-[44px] items-center gap-1 font-semibold hover:text-[#121512]"
                      >
                        <span>{t(lang, 'lastVisit')}</span>
                        {renderSortIcon('lastVisit')}
                      </button>
                    </th>
                    <th className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => toggleSort('status')}
                        className="inline-flex min-h-[44px] items-center gap-1 font-semibold hover:text-[#121512]"
                      >
                        <span>{t(lang, 'status')}</span>
                        {renderSortIcon('status')}
                      </button>
                    </th>
                    <th className="px-5 py-3 text-right">{t(lang, 'actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7]">
                  {filteredAndSortedMembers.map((member) => (
                    <tr
                      key={member.id}
                      onClick={() => setDetailMemberId(member.id)}
                      className="cursor-pointer hover:bg-[#FBFBFA]"
                    >
                      <td className="px-5 py-3.5 font-mono text-xs font-semibold text-[#52525B] tabular-nums">
                        {member.memberCode}
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-[#121512]">{member.name}</p>
                        <p className="text-xs text-[#52525B] tabular-nums">{member.phone}</p>
                      </td>
                      <td className="max-w-[200px] px-4 py-3.5 text-xs text-[#52525B]">
                        {member.notes || '-'}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#52525B] tabular-nums">
                        {formatDate(member.startDate)} - {formatDate(member.endDate)}
                      </td>
                      <td className="px-4 py-3.5">{renderDaysLeft(member.endDate)}</td>
                      <td className="px-4 py-3.5 text-xs text-[#52525B] tabular-nums">
                        {member.lastVisitAt ? (
                          <div>
                            <p className="font-medium text-[#121512]">{formatDateTime(member.lastVisitAt)}</p>
                            <p className="text-[11px] text-[#52525B]">
                              {member.visitHistory?.length || 0}x {t(lang, 'visitsCountLabel')}
                            </p>
                          </div>
                        ) : (
                          <span>-</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">{renderStatusBadge(member.status)}</td>
                      <td className="px-5 py-3.5" onClick={(e) => e.stopPropagation()}>
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setDetailMemberId(member.id)}
                            title="Kartu & Detail Member"
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-3 text-xs font-semibold text-[#121512] hover:bg-[#F4F4F5]"
                          >
                            <QrCode className="h-3.5 w-3.5 text-[#A84805]" aria-hidden="true" />
                            {t(lang, 'card')}
                          </button>
                          <a
                            href={buildWhatsAppUrl(
                              member.phone,
                              `Halo ${member.name}, masa aktif member Ersona Gym Anda berlaku hingga ${formatDate(member.endDate)}.`
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-3 text-xs font-semibold text-[#121512] hover:bg-[#F4F4F5]"
                          >
                            <MessageCircle className="h-3.5 w-3.5 text-[#A84805]" aria-hidden="true" />
                            WA
                          </a>
                          <button
                            type="button"
                            onClick={(e) => openRenewModal(e, member)}
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#A84805] px-3.5 text-xs font-semibold text-white hover:bg-[#8C3B03]"
                          >
                            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                            {t(lang, 'renew')}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Log Kunjungan Member Terbaru */}
      <section className="rounded-xl border border-[#E4E4E7] bg-white">
        <button
          type="button"
          aria-expanded={showVisitLog}
          onClick={() => setShowVisitLog((prev) => !prev)}
          className="flex min-h-[52px] w-full items-center justify-between gap-3 px-5 py-3.5 text-left hover:bg-[#FBFBFA]"
        >
          <div className="flex items-center gap-2">
            {showVisitLog ? (
              <ChevronDown className="h-4 w-4 text-[#A84805]" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-4 w-4 text-[#52525B]" aria-hidden="true" />
            )}
            <h2 className="text-sm font-bold text-[#121512]">{t(lang, 'memberVisitLogTitle')}</h2>
          </div>
          <span className="rounded-md border border-[#E4E4E7] bg-[#FBFBFA] px-2.5 py-0.5 text-xs font-semibold text-[#52525B] tabular-nums">
            {recentMemberVisits.length}
          </span>
        </button>

        {showVisitLog && (
          <div className="border-t border-[#E4E4E7]">
            {recentMemberVisits.length === 0 ? (
              <p className="p-5 text-center text-xs text-[#52525B]">{t(lang, 'noVisitsYet')}</p>
            ) : (
              <ul className="divide-y divide-[#E4E4E7]">
                {recentMemberVisits.map((visit) => (
                  <li
                    key={visit.id}
                    onClick={() => setDetailMemberId(visit.memberId)}
                    className="flex cursor-pointer items-center justify-between gap-3 px-5 py-3 text-xs hover:bg-[#FBFBFA]"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[#121512]">
                        {visit.memberName}{' '}
                        <span className="font-mono font-normal text-[#52525B]">
                          ({visit.memberCode})
                        </span>
                      </p>
                      <p className="mt-0.5 text-[#52525B] tabular-nums">
                        {formatDateTime(visit.visitedAt)}
                      </p>
                    </div>
                    <span className="shrink-0 rounded border border-[#E4E4E7] bg-[#FBFBFA] px-2 py-0.5 font-mono text-[10px] uppercase text-[#52525B]">
                      {visit.method === 'manual' ? 'Manual' : 'QR'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* Modal Detail Member + 3:4 Card + History */}
      <MemberDetailModal
        lang={lang}
        member={detailMember}
        onClose={() => setDetailMemberId(null)}
        onUpdatePhoto={onUpdateMemberPhoto}
        onRecordVisit={onRecordVisit}
      />

      {/* Modal Catat Kunjungan Member (Nama / Kode / Scan QR) */}
      {showQrModal && (
        <QrCheckInModal
          lang={lang}
          members={members}
          onClose={() => setShowQrModal(false)}
          onRecordVisit={onRecordVisit}
        />
      )}

      {/* Modal Perpanjang Member */}
      {renewTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="renew-modal-title"
          onClick={() => setRenewTarget(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-xl border border-[#E4E4E7] bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 id="renew-modal-title" className="text-base font-bold text-[#121512]">
                  {t(lang, 'renewMember')}
                </h2>
                <p className="text-xs text-[#52525B]">
                  {renewTarget.name} ({renewTarget.memberCode})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRenewTarget(null)}
                aria-label={t(lang, 'close')}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#52525B] hover:bg-[#F4F4F5]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleRenewSubmit} className="mt-4 space-y-3.5">
              <div>
                <label htmlFor="renew-months" className="mb-1 block text-xs font-medium text-[#52525B]">
                  {t(lang, 'renewDuration')}
                </label>
                <select
                  id="renew-months"
                  value={renewMonths}
                  onChange={(e) => {
                    const m = Number(e.target.value)
                    setRenewMonths(m)
                    setRenewEndDate(addMonthsToDateInput(renewStartDate, m))
                  }}
                  className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] bg-white px-3 text-sm text-[#121512]"
                >
                  {DURATION_OPTIONS.map((m) => (
                    <option key={m} value={m}>
                      {m} {t(lang, 'months')} ({formatRupiah(m * memberMonthlyPrice)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="renew-start" className="mb-1 block text-xs font-medium text-[#52525B]">
                    {t(lang, 'activeFrom')}
                  </label>
                  <input
                    id="renew-start"
                    type="date"
                    required
                    value={renewStartDate}
                    onChange={(e) => {
                      setRenewStartDate(e.target.value)
                      setRenewEndDate(addMonthsToDateInput(e.target.value, renewMonths))
                    }}
                    className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] px-3 text-sm text-[#121512] tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="renew-end" className="mb-1 block text-xs font-medium text-[#52525B]">
                    {t(lang, 'endsOn')}
                  </label>
                  <input
                    id="renew-end"
                    type="date"
                    required
                    value={renewEndDate}
                    onChange={(e) => setRenewEndDate(e.target.value)}
                    className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] px-3 text-sm text-[#121512] tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="renew-payment" className="mb-1 block text-xs font-medium text-[#52525B]">
                  {t(lang, 'paymentMethod')}
                </label>
                <select
                  id="renew-payment"
                  value={renewPayment}
                  onChange={(e) => setRenewPayment(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] bg-white px-3 text-sm text-[#121512]"
                >
                  {PAYMENT_METHODS.map((pm) => (
                    <option key={pm} value={pm}>
                      {pm}
                    </option>
                  ))}
                </select>
              </div>

              {renewPayment === 'QRIS' && (
                <QrisProofUpload
                  inputId="renew-qris-upload"
                  value={renewQrisProof}
                  onChange={setRenewQrisProof}
                />
              )}

              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setRenewTarget(null)}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-lg border border-[#E4E4E7] bg-white px-4 text-sm font-semibold text-[#121512] hover:bg-[#F4F4F5]"
                >
                  {t(lang, 'cancel')}
                </button>
                <button
                  type="submit"
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-lg bg-[#A84805] px-4 text-sm font-semibold text-white hover:bg-[#8C3B03]"
                >
                  {t(lang, 'save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
