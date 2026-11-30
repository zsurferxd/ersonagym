import { useEffect, useState } from 'react'
import { Check, CheckCircle2, Copy, ExternalLink, ImagePlus, X } from 'lucide-react'
import { formatDate, formatDateTime } from '../utils/formatters'
import { t } from '../utils/i18n'
import { convertImageToWebP } from '../utils/imageConverter'
import MemberCard, { getMemberCardUrl } from './MemberCard'

export default function MemberDetailModal({
  lang = 'id',
  member,
  onClose,
  onUpdatePhoto,
  onRecordVisit,
}) {
  const [copied, setCopied] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [checkInFeedback, setCheckInFeedback] = useState('')

  useEffect(() => {
    if (!member) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [member, onClose])

  if (!member) return null

  const cardUrl = getMemberCardUrl(member.memberCode)

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(cardUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Fallback
    }
  }

  const handlePhotoUpload = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploading(true)
    try {
      const webp = await convertImageToWebP(file, 600, 0.85)
      onUpdatePhoto(member.id, webp)
    } finally {
      setUploading(false)
    }
  }

  const handleManualCheckIn = () => {
    if (!onRecordVisit) return
    const res = onRecordVisit(member.id, { method: 'manual', force: true })
    if (res?.status === 'already_checked_in') {
      setCheckInFeedback(t(lang, 'alreadyCheckedInRecently'))
    } else if (res?.status === 'checked_in') {
      setCheckInFeedback(t(lang, 'checkInRecorded'))
    }
    setTimeout(() => setCheckInFeedback(''), 3000)
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="member-detail-title"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-[#E4E4E7] bg-white p-5 shadow-xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-3">
          <div>
            <h2 id="member-detail-title" className="text-base font-bold text-[#121512]">
              {t(lang, 'memberDetail')}: {member.name}
            </h2>
            <p className="font-mono text-xs text-[#52525B]">{member.memberCode}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup detail member"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#52525B] hover:bg-[#F4F4F5]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5 grid gap-6 md:grid-cols-12 md:items-start">
          {/* Left: 3:4 Member Card + Link + Photo Upload */}
          <div className="space-y-3 md:col-span-6">
            <MemberCard member={member} />

            <div className="flex flex-wrap gap-2">
              <label className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-3 text-xs font-semibold text-[#121512] hover:bg-[#F4F4F5]">
                <ImagePlus className="h-4 w-4 text-[#A84805]" aria-hidden="true" />
                <span>{uploading ? t(lang, 'processingPhoto') : t(lang, 'memberPhoto')}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoUpload}
                  className="sr-only"
                />
              </label>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-3 text-xs font-semibold text-[#121512] hover:bg-[#F4F4F5]"
              >
                {copied ? (
                  <>
                    <Check className="h-4 w-4 text-[#15803D]" aria-hidden="true" />
                    <span>{t(lang, 'copied')}</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4 text-[#A84805]" aria-hidden="true" />
                    <span>{t(lang, 'copyLink')}</span>
                  </>
                )}
              </button>
            </div>

            <div className="flex flex-col gap-2">
              {onRecordVisit && (
                <button
                  type="button"
                  onClick={handleManualCheckIn}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#A84805] px-4 text-xs font-semibold text-white hover:bg-[#8C3B03]"
                >
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>{t(lang, 'recordCheckIn')}</span>
                </button>
              )}
              {checkInFeedback && (
                <p className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 text-center text-xs font-semibold text-[#15803D]">
                  {checkInFeedback}
                </p>
              )}
              <a
                href={cardUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#121512] px-4 text-xs font-semibold text-white hover:bg-zinc-800"
              >
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                <span>{t(lang, 'openCardPage')}</span>
              </a>
            </div>
          </div>

          {/* Right: Info, Visit History & Membership History */}
          <div className="space-y-4 md:col-span-6">
            <div className="rounded-xl border border-[#E4E4E7] bg-[#FBFBFA] p-4 text-sm">
              <dl className="space-y-2">
                <div className="flex justify-between gap-2">
                  <dt className="text-[#52525B]">{t(lang, 'phone')}</dt>
                  <dd className="font-semibold tabular-nums text-[#121512]">{member.phone}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[#52525B]">{t(lang, 'notes')}</dt>
                  <dd className="text-right text-[#121512]">{member.notes || '-'}</dd>
                </div>
              </dl>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#121512]">{t(lang, 'visitHistoryMember')}</h3>
                <span className="rounded border border-[#E4E4E7] bg-[#FBFBFA] px-2 py-0.5 text-xs font-semibold text-[#52525B] tabular-nums">
                  {member.visitHistory?.length || 0}x
                </span>
              </div>
              {member.visitHistory?.length > 0 ? (
                <ul className="mt-2.5 max-h-48 space-y-1.5 overflow-y-auto">
                  {member.visitHistory.map((visit) => (
                    <li
                      key={visit.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[#E4E4E7] bg-[#FBFBFA] px-3 py-2 text-xs"
                    >
                      <span className="font-medium text-[#121512] tabular-nums">
                        {formatDateTime(visit.visitedAt)}
                      </span>
                      <span className="rounded border border-[#E4E4E7] bg-white px-2 py-0.5 font-mono text-[10px] uppercase text-[#52525B]">
                        {visit.method === 'manual' ? 'Manual' : 'QR'}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 rounded-lg border border-[#E4E4E7] bg-[#FBFBFA] p-3 text-xs text-[#52525B]">
                  {t(lang, 'noVisitsYet')}
                </p>
              )}
            </div>

            <div>
              <h3 className="text-sm font-bold text-[#121512]">{t(lang, 'activeHistory')}</h3>
              <ul className="mt-2.5 space-y-2">
                {[...(member.membershipHistory || [])].reverse().map((period, idx) => (
                  <li
                    key={idx}
                    className="rounded-lg border border-[#E4E4E7] bg-[#FBFBFA] p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#121512] tabular-nums">
                        {formatDate(period.startDate)} - {formatDate(period.endDate)}
                      </span>
                      <span className="rounded border border-[#E4E4E7] bg-white px-2 py-0.5 font-medium text-[#52525B] tabular-nums">
                        {period.months || 1} bln
                      </span>
                    </div>
                    {period.note && (
                      <p className="mt-1 text-[#52525B]">{period.note}</p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
