import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, Clock, QrCode, Users, XCircle } from 'lucide-react'
import { daysRemaining, formatDate, formatDateTime } from '../utils/formatters'
import { t } from '../utils/i18n'
import { getMemberCardUrl } from './MemberCard'

export default function MemberCheckInPage({ lang = 'id', memberCode, onCheckIn }) {
  const [result, setResult] = useState(null)
  const triggeredRef = useRef(false)

  useEffect(() => {
    if (triggeredRef.current) return
    triggeredRef.current = true
    setResult(onCheckIn(memberCode, { method: 'qr' }))
  }, [memberCode, onCheckIn])

  if (!result) return null

  const { status, member, visit } = result
  const isSuccess = status === 'checked_in' || status === 'already_checked_in'
  const isExpired = status === 'expired'
  const isNotFound = status === 'not_found'
  const left = member ? daysRemaining(member.endDate) : 0

  const handleForceCheckIn = () => {
    setResult(onCheckIn(memberCode, { method: 'qr', force: true }))
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#FBFBFA] p-4">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-[#E4E4E7] bg-white">
        {/* Top Obsidian Header */}
        <div className="flex items-center justify-between bg-[#121512] px-5 py-3.5 text-white">
          <div className="flex items-center gap-2">
            <img src="/logo.svg" alt="Ersona Gym" className="h-6 w-6" />
            <span className="text-sm font-bold tracking-tight">Ersona Gym</span>
          </div>
          <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-[#D06512]">
            <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
            {t(lang, 'qrCheckInTitle')}
          </span>
        </div>

        <div className="p-5">
          {isNotFound && (
            <div className="space-y-4 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#FEF2F2] text-[#B91C1C]">
                <XCircle className="h-6 w-6" aria-hidden="true" />
              </div>
              <div>
                <h1 className="text-base font-bold text-[#121512]">{t(lang, 'memberNotFound')}</h1>
                <p className="mt-1 font-mono text-xs text-[#52525B]">{memberCode}</p>
              </div>
              <a
                href="/?tab=members"
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-lg bg-[#A84805] px-4 text-sm font-semibold text-white hover:bg-[#8C3B03]"
              >
                {t(lang, 'goToMembersTab')}
              </a>
            </div>
          )}

          {member && (
            <div className="space-y-4">
              {/* Status Banner */}
              {isSuccess && (
                <div className="flex items-start gap-3 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-3.5">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#15803D]" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-[#15803D]">
                      {status === 'already_checked_in'
                        ? t(lang, 'alreadyCheckedInRecently')
                        : t(lang, 'checkInRecorded')}
                    </p>
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-[#166534] tabular-nums">
                      <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{formatDateTime(visit?.visitedAt)}</span>
                    </p>
                  </div>
                </div>
              )}

              {isExpired && (
                <div className="flex items-start gap-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#B91C1C]" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-[#B91C1C]">
                      {t(lang, 'membershipExpiredWarning')}
                    </p>
                    <p className="mt-0.5 text-xs text-[#991B1B]">
                      {t(lang, 'expiredDaysAgoPrefix')} {Math.abs(left)} {t(lang, 'daysAgo')} ({formatDate(member.endDate)})
                    </p>
                  </div>
                </div>
              )}

              {/* Member Identity */}
              <div className="flex items-center gap-3.5 rounded-xl border border-[#E4E4E7] bg-[#FBFBFA] p-3.5">
                {member.photoWebp ? (
                  <img
                    src={member.photoWebp}
                    alt={member.name}
                    className="h-14 w-14 shrink-0 rounded-xl border border-[#E4E4E7] object-cover"
                  />
                ) : (
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-[#E4E4E7] bg-white text-base font-bold text-[#121512]">
                    {String(member.name || 'M')
                      .split(' ')
                      .slice(0, 2)
                      .map((p) => p[0])
                      .join('')
                      .toUpperCase()}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-[#A84805] tabular-nums">
                      {member.memberCode}
                    </span>
                    <span className="text-xs font-medium text-[#52525B] tabular-nums">
                      {member.visitHistory?.length || 0}x {t(lang, 'visitsCountLabel')}
                    </span>
                  </div>
                  <h1 className="truncate text-base font-bold text-[#121512]">{member.name}</h1>
                  <p className="text-xs text-[#52525B] tabular-nums">
                    {t(lang, 'activePeriod')}: {formatDate(member.startDate)} - {formatDate(member.endDate)}
                  </p>
                </div>
              </div>

              {/* Recent visits */}
              {member.visitHistory?.length > 0 && (
                <div>
                  <h2 className="text-xs font-semibold text-[#52525B]">{t(lang, 'recentVisits')}</h2>
                  <ul className="mt-2 max-h-40 space-y-1.5 overflow-y-auto">
                    {member.visitHistory.slice(0, 5).map((v) => (
                      <li
                        key={v.id}
                        className="flex items-center justify-between rounded-lg border border-[#E4E4E7] bg-[#FBFBFA] px-3 py-2 text-xs"
                      >
                        <span className="font-medium text-[#121512] tabular-nums">
                          {formatDateTime(v.visitedAt)}
                        </span>
                        <span className="rounded border border-[#E4E4E7] bg-white px-2 py-0.5 font-mono text-[10px] uppercase text-[#52525B]">
                          {v.method === 'manual' ? 'Manual' : 'QR'}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Actions */}
              <div className="flex flex-col gap-2 pt-1">
                {isExpired && (
                  <button
                    type="button"
                    onClick={handleForceCheckIn}
                    className="inline-flex min-h-[44px] w-full items-center justify-center rounded-lg border border-[#E4E4E7] bg-white px-4 text-sm font-semibold text-[#121512] hover:bg-[#F4F4F5]"
                  >
                    {t(lang, 'recordVisitAnyway')}
                  </button>
                )}
                <div className="flex gap-2">
                  <a
                    href={getMemberCardUrl(member.memberCode)}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-lg border border-[#E4E4E7] bg-white px-3 text-xs font-semibold text-[#121512] hover:bg-[#F4F4F5]"
                  >
                    {t(lang, 'card')}
                  </a>
                  <a
                    href="/?tab=members"
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#A84805] px-3 text-xs font-semibold text-white hover:bg-[#8C3B03]"
                  >
                    <Users className="h-4 w-4" aria-hidden="true" />
                    <span>{t(lang, 'goToMembersTab')}</span>
                  </a>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
