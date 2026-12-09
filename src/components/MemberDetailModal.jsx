import { useEffect, useId, useState } from 'react'
import {
  canDeleteMembershipPeriod,
  canDeleteNewMember,
  canModifyNewMember,
} from '../repositories/memberRepo'
import { getPublicMemberCardUrl } from '../utils/domainRouter'
import {
  computeMembershipEndDateKey,
  formatDate,
  formatDateTime,
  formatRupiah,
  getLocalDateKey,
} from '../utils/formatters'
import { t } from '../utils/i18n'
import { MemberCard } from './MemberCard'
import { QrisProofUpload } from './QrisProofUpload'

export function MemberDetailModal({
  member,
  lang = 'id',
  canEditMembers = false,
  onClose,
  onRenew,
  onUpdatePhoto,
  onUpdateMember,
  onUpdatePhone,
  onCorrectPeriod,
  onDeleteMember,
  onDeletePeriod,
  onRecordVisit,
}) {
  const formId = useId()
  const [copied, setCopied] = useState(false)
  const [photoUploading, setPhotoUploading] = useState(false)
  const [editingProfile, setEditingProfile] = useState(false)
  const [editForm, setEditForm] = useState({
    name: member?.name || '',
    phone: member?.phone || '',
    notes: member?.notes || '',
  })
  const [savingProfile, setSavingProfile] = useState(false)
  const [editingPhone, setEditingPhone] = useState(false)
  const [phoneDraft, setPhoneDraft] = useState(member?.phone || '')
  const [savingPhone, setSavingPhone] = useState(false)

  const [editingPeriod, setEditingPeriod] = useState(false)
  const [periodForm, setPeriodForm] = useState(() => ({
    months: member?.membershipPeriods?.[0]?.months || 1,
    endDate: member?.endDate ? getLocalDateKey(member.endDate) : '',
    startDate: member?.startDate
      ? getLocalDateKey(member.startDate)
      : getLocalDateKey(new Date().toISOString()),
  }))
  const [savingPeriod, setSavingPeriod] = useState(false)

  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirmDeletePeriodId, setConfirmDeletePeriodId] = useState(null)
  const [deletingPeriodId, setDeletingPeriodId] = useState(null)
  const [checkingIn, setCheckingIn] = useState(false)
  const [feedback, setFeedback] = useState({ type: '', text: '' })

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.defaultPrevented) return
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  if (!member) return null

  const publicCardUrl = getPublicMemberCardUrl(member.cardToken)
  const within24h = canModifyNewMember(member)
  const within5Days = canDeleteNewMember(member)
  const dateOnly = member.isFree || member.customRegistration || member.membershipHistory?.[0]?.note === 'Member lama (migrasi sistem)'
  const canCorrect = canEditMembers && (member.isFree ||
    (within24h && !member.membershipPeriods?.some(p => p.actionType === 'renew')))
  const correctedEndKey = dateOnly ? periodForm.endDate : computeMembershipEndDateKey(periodForm.startDate, periodForm.months)

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(publicCardUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      setFeedback({ type: 'error', text: 'Gagal menyalin link kartu.' })
    }
  }

  const handlePhotoChange = async (webpDataUrl) => {
    setPhotoUploading(true)
    setFeedback({ type: '', text: '' })
    try {
      await onUpdatePhoto(member.id, webpDataUrl)
      setFeedback({ type: 'success', text: 'Foto member berhasil diperbarui.' })
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Gagal memperbarui foto.' })
    } finally {
      setPhotoUploading(false)
    }
  }

  const handleSaveProfile = async (e) => {
    e.preventDefault()
    if (!editForm.name.trim() || !editForm.phone.trim()) {
      setFeedback({ type: 'error', text: 'Nama dan nomor HP wajib diisi.' })
      return
    }
    setSavingProfile(true)
    setFeedback({ type: '', text: '' })
    try {
      await onUpdateMember(member.id, {
        name: editForm.name.trim(),
        phone: editForm.phone.trim(),
        notes: editForm.notes.trim(),
      })
      setEditingProfile(false)
      setFeedback({ type: 'success', text: 'Profil member diperbarui.' })
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Gagal memperbarui profil member.' })
    } finally {
      setSavingProfile(false)
    }
  }

  const handleSavePhone = async (e) => {
    e.preventDefault()
    if (!phoneDraft.trim()) return
    setSavingPhone(true)
    setFeedback({ type: '', text: '' })
    try {
      await onUpdatePhone(member.id, phoneDraft)
      setEditingPhone(false)
      setFeedback({ type: 'success', text: 'Nomor HP member diperbarui.' })
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Gagal memperbarui nomor HP.' })
    } finally {
      setSavingPhone(false)
    }
  }

  const handleSavePeriodCorrection = async (e) => {
    e.preventDefault()
    if (!onCorrectPeriod) return
    setSavingPeriod(true)
    setFeedback({ type: '', text: '' })
    try {
      await onCorrectPeriod(member.id, {
        isFree: member.isFree,
        months: periodForm.months,
        startDate: `${periodForm.startDate}T00:00:00+07:00`,
        endDate: `${correctedEndKey}T23:59:59+07:00`,
      })
      setEditingPeriod(false)
      setFeedback({
        type: 'success',
        text: member.isFree
          ? 'Masa akses member Free berhasil diperbarui.'
          : 'Masa aktif member baru berhasil dikoreksi (<24 jam).',
      })
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Gagal mengoreksi masa aktif member.' })
    } finally {
      setSavingPeriod(false)
    }
  }

  const handleRecordManualVisit = async () => {
    setCheckingIn(true)
    setFeedback({ type: '', text: '' })
    try {
      const res = await onRecordVisit(member.cardToken || member.memberCode, {
        method: 'manual',
        force: true,
      })
      if (res?.status === 'recorded') {
        setFeedback({
          type: 'success',
          text: `${t(lang, 'checkInRecorded')} (Total: ${res.totalVisits}x)`,
        })
      } else if (res?.status === 'already_checked_in') {
        setFeedback({
          type: 'success',
          text: `${t(lang, 'alreadyCheckedInRecently')} (Total: ${res.totalVisits}x)`,
        })
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Gagal mencatat kunjungan.' })
    } finally {
      setCheckingIn(false)
    }
  }

  const handleDelete = async () => {
    setDeleting(true)
    setFeedback({ type: '', text: '' })
    try {
      await onDeleteMember(member.id)
      onClose()
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Gagal menghapus member.' })
      setDeleting(false)
    }
  }

  const handleDeletePeriod = async (period) => {
    if (!onDeletePeriod) return
    setDeletingPeriodId(period.id)
    setFeedback({ type: '', text: '' })
    try {
      await onDeletePeriod({
        memberId: member.id,
        periodId: period.source === 'period' ? period.periodId : null,
        historyIndex: period.source === 'history' ? period.historyIndex : null,
      })
      setConfirmDeletePeriodId(null)
      setFeedback({
        type: 'success',
        text: 'Perpanjangan dihapus dan masa aktif dikembalikan ke periode sebelumnya.',
      })
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Gagal menghapus perpanjangan.' })
    } finally {
      setDeletingPeriodId(null)
    }
  }

  const periodsToShow =
    Array.isArray(member.membershipPeriods) && member.membershipPeriods.length > 0
      ? member.membershipPeriods.map((p) => ({
          ...p,
          source: 'period',
          periodId: p.id,
          historyIndex: null,
        }))
      : (member.membershipHistory || []).map((hist, idx) => ({
          id: `hist-${idx}-${hist.startDate || ''}`,
          source: 'history',
          periodId: null,
          historyIndex: idx,
          actionType: idx > 0 || hist.note?.toLowerCase().includes('perpanjang') ? 'renew' : 'new',
          months: hist.months || 1,
          startDate: hist.startDate,
          endDate: hist.endDate,
          totalAmount: 0,
          paymentMethod: '-',
          recordedByName: member.createdByName || '',
          notes: hist.note || 'Membership',
          createdAt: hist.createdAt || hist.startDate,
        }))

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label={t(lang, 'close')}
        onClick={onClose}
        className="fixed inset-0 bg-abyssal/50 cursor-default"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="member-detail-title"
        className="relative z-10 w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-lg border border-border-subtle bg-surface shadow-xl"
      >
        <header className="sticky top-0 z-10 flex items-center justify-between border-b border-border-subtle bg-surface px-6 py-4">
          <div>
            <h2 id="member-detail-title" className="text-lg font-bold text-abyssal">
              {t(lang, 'memberDetail')}
            </h2>
            <p className="font-mono text-xs text-ink-muted">
              {member.memberCode} · Terdaftar {formatDateTime(member.createdAt)}
            </p>
            {member.isFree ? (
              <p className="mt-1 text-xs font-semibold text-brand-primary-hover">Free · Kartu Perumahan</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t(lang, 'close')}
            className="min-h-[38px] min-w-[38px] rounded border border-border-subtle bg-surface text-sm font-bold text-ink-muted hover:text-abyssal hover:bg-surface-muted"
          >
            ×
          </button>
        </header>

        <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-4">
            {member.photoUrl ? (
              <div className="rounded-md border border-border-subtle bg-canvas p-3 flex items-center gap-3">
                <img
                  src={member.photoUrl}
                  alt={`Foto ${member.name}`}
                  width={64}
                  height={64}
                  className="h-16 w-16 shrink-0 rounded-md object-cover border border-border-subtle bg-white"
                />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-abyssal">Foto Verifikasi Staf</p>
                  <p className="text-[11px] text-ink-muted">
                    Hanya terlihat oleh Staf &amp; Owner (tidak tampil di kartu member).
                  </p>
                </div>
              </div>
            ) : null}

            <MemberCard member={member} lang={lang} />

            <div className="rounded-md border border-border-subtle bg-canvas p-3 space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                Link Kartu Publik
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={publicCardUrl}
                  aria-label="Link kartu member publik"
                  className="flex-1 min-w-0 min-h-[36px] rounded border border-border-subtle bg-white px-2.5 font-mono text-xs text-abyssal"
                />
                <button
                  type="button"
                  onClick={handleCopy}
                  className="min-h-[36px] shrink-0 rounded bg-abyssal px-3 text-xs font-semibold text-white hover:bg-abyssal-soft"
                >
                  {copied ? t(lang, 'copied') : t(lang, 'copyLink')}
                </button>
              </div>
              <a
                href={publicCardUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[36px] items-center text-xs font-semibold text-brand-primary-hover hover:underline"
              >
                {t(lang, 'openCardPage')}
              </a>
            </div>
          </div>

          <div className="lg:col-span-7 space-y-5">
            {feedback.text ? (
              <div
                role="status"
                className={`rounded-md border px-3.5 py-2.5 text-xs font-semibold ${
                  feedback.type === 'error'
                    ? 'border-red-200 bg-red-50 text-signal-danger'
                    : 'border-emerald-200 bg-[#F0FDF4] text-signal-success'
                }`}
              >
                {feedback.text}
              </div>
            ) : null}

            {/* Section 1: Data Member & Edit Profil */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                  Data Member
                </h3>
                {canEditMembers ? (
                  <button
                    type="button"
                    onClick={() => {
                      setEditForm({
                        name: member.name || '',
                        phone: member.phone || '',
                        notes: member.notes || '',
                      })
                      setEditingProfile((prev) => !prev)
                    }}
                    className="min-h-[34px] rounded-md border border-border-subtle bg-surface px-3 text-xs font-semibold text-abyssal hover:bg-surface-muted"
                  >
                    {editingProfile ? t(lang, 'cancel') : 'Edit Profil'}
                  </button>
                ) : null}
              </div>

              {editingProfile && canEditMembers ? (
              <form
                onSubmit={handleSaveProfile}
                className="rounded-md border border-border-subtle bg-canvas p-4 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor={`${formId}-name`}
                      className="block text-xs font-semibold text-abyssal mb-1"
                    >
                      {t(lang, 'fullName')}
                    </label>
                    <input
                      id={`${formId}-name`}
                      type="text"
                      required
                      value={editForm.name}
                      onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))}
                      className="w-full min-h-[40px] rounded border border-border-subtle bg-white px-3 text-sm text-abyssal"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={`${formId}-phone`}
                      className="block text-xs font-semibold text-abyssal mb-1"
                    >
                      {t(lang, 'phone')}
                    </label>
                    <input
                      id={`${formId}-phone`}
                      type="tel"
                      required
                      value={editForm.phone}
                      onChange={(e) => setEditForm((p) => ({ ...p, phone: e.target.value }))}
                      className="w-full min-h-[40px] rounded border border-border-subtle bg-white px-3 font-mono text-sm text-abyssal"
                    />
                  </div>
                </div>
                <div>
                  <label
                    htmlFor={`${formId}-notes`}
                    className="block text-xs font-semibold text-abyssal mb-1"
                  >
                    {t(lang, 'notes')}
                  </label>
                  <input
                    id={`${formId}-notes`}
                    type="text"
                    value={editForm.notes}
                    onChange={(e) => setEditForm((p) => ({ ...p, notes: e.target.value }))}
                    className="w-full min-h-[40px] rounded border border-border-subtle bg-white px-3 text-sm text-abyssal"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="min-h-[38px] rounded bg-brand-primary px-4 text-xs font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
                  >
                    {savingProfile ? t(lang, 'saving') : t(lang, 'save')}
                  </button>
                </div>
              </form>
            ) : (
              <div className="rounded-md border border-border-subtle bg-canvas p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <p className="text-ink-muted font-medium">{t(lang, 'phone')}</p>
                  {editingPhone ? (
                    <form onSubmit={handleSavePhone} className="mt-1 flex items-center gap-1.5">
                      <input
                        type="tel"
                        aria-label={t(lang, 'phone')}
                        value={phoneDraft}
                        onChange={(e) => setPhoneDraft(e.target.value)}
                        className="min-h-[34px] w-full min-w-0 rounded border border-border-subtle bg-white px-2 font-mono text-xs text-abyssal"
                      />
                      <button
                        type="submit"
                        disabled={savingPhone}
                        className="min-h-[34px] rounded bg-brand-primary px-2.5 text-[11px] font-semibold text-white disabled:opacity-60"
                      >
                        {savingPhone ? '...' : t(lang, 'save')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPhoneDraft(member.phone || '')
                          setEditingPhone(false)
                        }}
                        className="min-h-[34px] rounded border border-border-subtle bg-surface px-2 text-[11px] font-semibold text-abyssal"
                      >
                        {t(lang, 'cancel')}
                      </button>
                    </form>
                  ) : (
                    <div className="mt-0.5 flex flex-wrap items-center gap-2">
                      <p className="font-mono font-semibold text-abyssal">{member.phone}</p>
                      <button
                        type="button"
                        onClick={() => {
                          setPhoneDraft(member.phone || '')
                          setEditingPhone(true)
                        }}
                        className="text-[11px] font-semibold text-brand-primary-hover underline"
                      >
                        Ubah
                      </button>
                    </div>
                  )}
                </div>
                <div>
                  <p className="text-ink-muted font-medium">{t(lang, 'notes')}</p>
                  <p className="mt-0.5 text-abyssal">{member.notes || '-'}</p>
                </div>
                <div>
                  <p className="text-ink-muted font-medium">Didaftarkan Oleh</p>
                  <p className="mt-0.5 font-semibold text-abyssal">
                    {member.createdByName || 'Sistem Costa Gym'}
                  </p>
                </div>
              </div>
            )}
            </div>

            {canEditMembers ? (
              <div className="space-y-1.5">
                <QrisProofUpload
                  label={photoUploading ? t(lang, 'processingPhoto') : t(lang, 'memberPhoto')}
                  value={member.photoUrl}
                  onChange={handlePhotoChange}
                  lang={lang}
                  maxWidth={600}
                  maxPhotos={1}
                  compact
                  enableCamera
                  idPrefix="member-photo"
                />
              </div>
            ) : null}

            {/* Section 2: Kunjungan Gym */}
            <div className="space-y-2.5 pt-4 border-t border-border-subtle">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                    {t(lang, 'visitHistoryMember')}
                  </h3>
                  <p className="font-mono text-[11px] font-semibold text-abyssal tabular-nums mt-0.5">
                    {member.visitCount || 0} {t(lang, 'visitsCountLabel')}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={checkingIn}
                  onClick={handleRecordManualVisit}
                  className="min-h-[38px] rounded-md bg-brand-primary px-4 text-xs font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
                >
                  {checkingIn ? t(lang, 'saving') : t(lang, 'recordCheckIn')}
                </button>
              </div>
              {member.visitHistory && member.visitHistory.length > 0 ? (
                <ul className="max-h-36 overflow-y-auto divide-y divide-border-subtle rounded-md border border-border-subtle bg-surface">
                  {member.visitHistory.slice(0, 15).map((v) => (
                    <li
                      key={v.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-mono text-abyssal tabular-nums">
                          {formatDateTime(v.visitedAt)}
                        </span>
                        {v.recordedByName ? (
                          <p className="text-[11px] text-ink-muted">Oleh: {v.recordedByName}</p>
                        ) : null}
                      </div>
                      <span className="rounded bg-canvas px-2 py-0.5 font-mono text-[11px] font-semibold text-ink-muted uppercase border border-border-subtle">
                        {v.method}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-md border border-border-subtle bg-canvas px-3 py-3 text-xs text-ink-muted">
                  {t(lang, 'noVisitsYet')}
                </p>
              )}
            </div>

            {/* Section 3: Masa Aktif & Perpanjangan */}
            {!member.isFree || canCorrect ? (
            <div className="space-y-2.5 pt-4 border-t border-border-subtle">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                  {member.isFree
                    ? 'Masa Akses Free'
                    : `${t(lang, 'activeHistory')} (${periodsToShow.length} Catatan)`}
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  {canCorrect ? (
                    <button
                      type="button"
                      onClick={() => {
                        setPeriodForm({
                          months: member.membershipPeriods?.[0]?.months || 1,
                          endDate: member.endDate ? getLocalDateKey(member.endDate) : '',
                          startDate: member.startDate
                            ? getLocalDateKey(member.startDate)
                            : getLocalDateKey(new Date().toISOString()),
                        })
                        setEditingPeriod((prev) => !prev)
                      }}
                      className="min-h-[38px] rounded-md border border-amber-300 bg-[#FEF3C7] px-3 text-xs font-semibold text-[#92400E] hover:bg-amber-200"
                    >
                      {editingPeriod
                        ? t(lang, 'cancel')
                        : member.isFree
                          ? 'Ubah Masa Akses'
                          : 'Koreksi Masa Aktif (<24 Jam)'}
                    </button>
                  ) : null}
                  {!member.isFree ? (
                    <button
                      type="button"
                      onClick={() => onRenew(member)}
                      className="min-h-[38px] rounded-md bg-abyssal px-4 text-xs font-semibold text-white hover:bg-abyssal/90"
                    >
                      {t(lang, 'renewMember')}
                    </button>
                  ) : null}
                </div>
              </div>

              {editingPeriod && canCorrect ? (
                <form
                  onSubmit={handleSavePeriodCorrection}
                  className="rounded-md border border-amber-300 bg-[#FEF3C7]/60 p-4 space-y-3"
                >
                  <div>
                    <p className="text-xs font-bold text-[#92400E]">
                      Koreksi masa aktif (24 jam pertama)
                    </p>
                    <p className="text-[11px] text-[#92400E] mt-0.5">
                      {dateOnly ? 'Hanya tanggal yang berubah. Tidak ada perubahan pembayaran.' : 'Perubahan ini memperbaiki masa aktif dan nominal transaksi pendaftaran awal.'}
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {!dateOnly && <div>
                      <label
                        htmlFor={`${formId}-corr-months`}
                        className="block text-xs font-semibold text-abyssal mb-1"
                      >
                        Durasi (Bulan)
                      </label>
                      <select
                        id={`${formId}-corr-months`}
                        value={periodForm.months}
                        onChange={(e) =>
                          setPeriodForm((p) => ({ ...p, months: Number(e.target.value) }))
                        }
                        className="w-full min-h-[38px] rounded border border-border-subtle bg-white px-2.5 text-xs font-semibold text-abyssal"
                      >
                        {[1, 2, 3, 6, 12].map((m) => (
                          <option key={m} value={m}>
                            {m} Bulan
                          </option>
                        ))}
                      </select>
                    </div>}
                    <div>
                      <label
                        htmlFor={`${formId}-corr-start`}
                        className="block text-xs font-semibold text-abyssal mb-1"
                      >
                        Tanggal Mulai
                      </label>
                      <input
                        id={`${formId}-corr-start`}
                        type="date"
                        required
                        value={periodForm.startDate}
                        onChange={(e) => setPeriodForm((p) => ({ ...p, startDate: e.target.value }))}
                        className="w-full min-h-[38px] rounded border border-border-subtle bg-white px-2.5 text-xs text-abyssal"
                      />
                    </div>
                    <div>
                      {dateOnly ? <label className="block text-xs font-semibold text-abyssal">Aktif Sampai
                        <input required type="date" value={periodForm.endDate} min={periodForm.startDate}
                          onChange={e => setPeriodForm(p => ({ ...p, endDate: e.target.value }))}
                          className="mt-1 w-full min-h-[38px] rounded border border-border-subtle bg-white px-2.5" />
                      </label> : <><p className="text-xs font-semibold text-abyssal mb-1">Berakhir Baru</p>
                      <p className="min-h-[38px] flex items-center rounded border border-border-subtle bg-white px-2.5 font-mono text-xs font-semibold text-abyssal">
                        {formatDate(correctedEndKey)}
                      </p></>}
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingPeriod(false)}
                      className="min-h-[36px] rounded border border-border-subtle bg-white px-3 text-xs font-semibold text-abyssal"
                    >
                      {t(lang, 'cancel')}
                    </button>
                    <button
                      type="submit"
                      disabled={savingPeriod}
                      className="min-h-[36px] rounded bg-brand-primary px-4 text-xs font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
                    >
                      {savingPeriod ? t(lang, 'saving') : member.isFree ? 'Simpan Masa Akses' : 'Simpan Koreksi'}
                    </button>
                  </div>
                </form>
              ) : null}

              {!member.isFree ? (
                <ul className="max-h-56 overflow-y-auto divide-y divide-border-subtle rounded-md border border-border-subtle bg-surface">
                  {periodsToShow.map((period) => {
                    const canDeletePeriod =
                      canEditMembers &&
                      Boolean(onDeletePeriod) &&
                      periodsToShow.length > 1 &&
                      canDeleteMembershipPeriod(period)
                    const isConfirming = confirmDeletePeriodId === period.id
                    const isDeleting = deletingPeriodId === period.id
                    return (
                      <li key={period.id} className="px-3 py-2.5 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-abyssal">
                            {period.actionType === 'renew'
                              ? 'Perpanjangan'
                              : period.actionType === 'correction'
                                ? 'Koreksi Masa Aktif'
                                : 'Pendaftaran Baru'}{' '}
                            ({period.months} {t(lang, 'months')})
                          </span>
                          <span className="font-mono text-ink-muted tabular-nums whitespace-nowrap">
                            {formatDate(period.startDate)} - {formatDate(period.endDate)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span>
                              {period.totalAmount > 0 ? `${formatRupiah(period.totalAmount)} (${period.paymentMethod})` : period.notes || 'Tercatat'}
                            </span>
                            {Number(period.discountAmount || 0) > 0 ? (
                              <span className="inline-block rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                                Diskon -{formatRupiah(period.discountAmount)}
                              </span>
                            ) : null}
                          </span>
                          <div className="flex items-center gap-2">
                            <span>Dicatat: {period.recordedByName || 'Staf Costa Gym'}</span>
                            {canDeletePeriod && !isConfirming ? (
                              <button
                                type="button"
                                onClick={() => setConfirmDeletePeriodId(period.id)}
                                className="min-h-[26px] rounded border border-red-200 bg-white px-2 text-[10px] font-semibold text-signal-danger hover:bg-red-50"
                              >
                                Hapus
                              </button>
                            ) : null}
                          </div>
                        </div>
                        {canDeletePeriod && isConfirming ? (
                          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded border border-red-200 bg-red-50 px-2.5 py-1.5">
                            <span className="text-[11px] font-semibold text-signal-danger">
                              Hapus perpanjangan ini? Masa aktif akan mundur ke periode sebelumnya (riwayat transaksi tidak dihapus).
                            </span>
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() => setConfirmDeletePeriodId(null)}
                                className="min-h-[28px] rounded border border-border-subtle bg-white px-2.5 text-[11px] font-semibold text-abyssal"
                              >
                                {t(lang, 'cancel')}
                              </button>
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() => handleDeletePeriod(period)}
                                className="min-h-[28px] rounded bg-signal-danger px-2.5 text-[11px] font-semibold text-white disabled:opacity-60"
                              >
                                {isDeleting ? t(lang, 'saving') : 'Ya, Hapus'}
                              </button>
                            </div>
                          </div>
                        ) : null}
                      </li>
                    )
                  })}
                </ul>
              ) : null}
            </div>
            ) : null}

            {canEditMembers ? (
              <div className="pt-3 border-t border-border-subtle">
                {within5Days ? (
                  confirmDelete ? (
                    <div className="flex flex-wrap items-center gap-2 w-full justify-between rounded-md border border-red-200 bg-red-50 px-3 py-2">
                      <span className="text-xs font-semibold text-signal-danger">
                        Hapus member baru (&lt;5 hari) {member.name}? Riwayat transaksi tetap tersimpan terpisah.
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(false)}
                          className="min-h-[34px] rounded border border-border-subtle bg-white px-3 text-xs font-semibold text-abyssal"
                        >
                          {t(lang, 'cancel')}
                        </button>
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={handleDelete}
                          className="min-h-[34px] rounded bg-signal-danger px-3 text-xs font-semibold text-white disabled:opacity-60"
                        >
                          {deleting ? t(lang, 'saving') : t(lang, 'deleteBtn')}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] text-ink-muted">
                        Dapat dihapus dalam 5 hari sejak pendaftaran.
                      </p>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(true)}
                        className="min-h-[36px] rounded border border-red-200 bg-white px-3 text-xs font-semibold text-signal-danger hover:bg-red-50"
                      >
                        {t(lang, 'deleteBtn')} Member (&lt;5 Hari)
                      </button>
                    </div>
                  )
                ) : (
                  <p className="rounded-md border border-border-subtle bg-canvas px-3 py-2 text-[11px] text-ink-muted">
                    {member.isFree
                      ? 'Batas 5 hari untuk menghapus member telah lewat. Masa akses masih bisa diubah.'
                      : 'Batas 5 hari untuk menghapus member telah lewat. Member tetap tersimpan dan bisa diperpanjang.'}
                  </p>
                )}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}
