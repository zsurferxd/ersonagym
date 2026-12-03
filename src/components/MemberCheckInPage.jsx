import { useCallback, useEffect, useRef, useState } from 'react'
import { memberRepo } from '../repositories/memberRepo'
import { daysRemaining, formatDate, formatDateTime } from '../utils/formatters'
import { t } from '../utils/i18n'

export function MemberCheckInPage({
  tokenOrCode,
  lang = 'id',
  onCheckedIn,
  onGoToMembers,
  onBackToApp,
}) {
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(true)
  const [forcing, setForcing] = useState(false)
  const [error, setError] = useState('')
  const onCheckedInRef = useRef(onCheckedIn)

  useEffect(() => {
    onCheckedInRef.current = onCheckedIn
  }, [onCheckedIn])

  const performCheckIn = useCallback(
    async (force = false) => {
      if (force) setForcing(true)
      else setLoading(true)
      setError('')

      try {
        const res = await memberRepo.recordVisit(tokenOrCode, { method: 'qr', force })
        setResult(res)
        if (res?.status === 'recorded') {
          onCheckedInRef.current?.(res)
        }
      } catch (err) {
        setError(err.message || 'Gagal mencatat check-in member.')
      } finally {
        setLoading(false)
        setForcing(false)
      }
    },
    [tokenOrCode]
  )

  useEffect(() => {
    let active = true
    memberRepo
      .recordVisit(tokenOrCode, { method: 'qr', force: false })
      .then((res) => {
        if (!active) return
        setResult(res)
        setError('')
        if (res?.status === 'recorded') {
          onCheckedInRef.current?.(res)
        }
      })
      .catch((err) => {
        if (!active) return
        setError(err.message || 'Gagal mencatat check-in member.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [tokenOrCode])

  const member = result?.member
  const rem = member ? daysRemaining(member.endDate) : 0

  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-md rounded-lg border border-border-subtle bg-surface overflow-hidden shadow-xs">
        <header className="bg-abyssal px-5 py-4 text-white flex items-center justify-between">
          <span className="text-sm font-extrabold tracking-[0.16em] uppercase">COSTA GYM</span>
          <span className="font-mono text-xs text-slate-300">QR CHECK-IN</span>
        </header>

        <div className="p-6 space-y-5">
          {loading ? (
            <p className="text-sm font-medium text-ink-muted text-center py-6">
              {t(lang, 'loadingData')}
            </p>
          ) : error ? (
            <div className="space-y-4">
              <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-signal-danger">
                {error}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => performCheckIn(false)}
                  className="flex-1 min-h-[42px] rounded-md bg-brand-primary px-4 text-xs font-semibold text-white hover:bg-brand-primary-hover"
                >
                  {t(lang, 'retry')}
                </button>
                <button
                  type="button"
                  onClick={onBackToApp}
                  className="min-h-[42px] rounded-md border border-border-subtle px-4 text-xs font-semibold text-abyssal hover:bg-surface-muted"
                >
                  {t(lang, 'close')}
                </button>
              </div>
            </div>
          ) : !member || result?.status === 'not_found' ? (
            <div className="text-center space-y-4 py-3">
              <h1 className="text-lg font-bold text-abyssal">{t(lang, 'memberNotFound')}</h1>
              <p className="text-xs font-mono text-ink-muted break-all">{tokenOrCode}</p>
              <button
                type="button"
                onClick={onGoToMembers}
                className="w-full min-h-[44px] rounded-md bg-brand-primary px-4 text-xs font-semibold text-white hover:bg-brand-primary-hover"
              >
                {t(lang, 'goToMembersTab')}
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center gap-3.5">
                {member.photoUrl ? (
                  <img
                    src={member.photoUrl}
                    alt={member.name}
                    width={56}
                    height={56}
                    className="h-14 w-14 rounded-md object-cover border border-border-subtle"
                  />
                ) : (
                  <div className="flex h-14 w-14 items-center justify-center rounded-md border border-border-subtle bg-surface-muted font-mono text-base font-bold text-abyssal">
                    {member.name?.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="font-mono text-xs font-semibold text-brand-primary-hover">
                    {member.memberCode}
                  </p>
                  <h1 className="text-lg font-bold text-abyssal truncate">{member.name}</h1>
                  <p className="text-xs text-ink-muted">
                    {t(lang, 'endsOn')}: {formatDate(member.endDate)}
                  </p>
                </div>
              </div>

              {result.status === 'recorded' ? (
                <div className="rounded-md border border-emerald-200 bg-[#F0FDF4] p-4 space-y-1">
                  <p className="text-sm font-bold text-signal-success">
                    {t(lang, 'checkInRecorded')}
                  </p>
                  <p className="text-xs text-abyssal">
                    {result.visit?.visitedAt ? formatDateTime(result.visit.visitedAt) : ''} · Total:{' '}
                    <span className="font-mono font-bold tabular-nums">{result.totalVisits}x</span>
                  </p>
                </div>
              ) : result.status === 'already_checked_in' ? (
                <div className="rounded-md border border-amber-300 bg-[#FEF3C7] p-4 space-y-2">
                  <p className="text-sm font-bold text-[#92400E]">
                    {t(lang, 'alreadyCheckedInRecently')}
                  </p>
                  <p className="text-xs text-abyssal">
                    Total:{' '}
                    <span className="font-mono font-bold tabular-nums">{result.totalVisits}x</span>
                  </p>
                </div>
              ) : (
                <div className="rounded-md border border-red-200 bg-red-50 p-4 space-y-3">
                  <p className="text-sm font-bold text-signal-danger">
                    {t(lang, 'membershipExpiredWarning')}
                  </p>
                  <p className="text-xs text-abyssal">
                    {t(lang, 'expiredDaysAgoPrefix')} {Math.abs(rem)} {t(lang, 'daysAgo')}.
                  </p>
                  <button
                    type="button"
                    disabled={forcing}
                    onClick={() => performCheckIn(true)}
                    className="min-h-[40px] rounded-md bg-brand-primary px-3.5 text-xs font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
                  >
                    {forcing ? t(lang, 'saving') : t(lang, 'recordVisitAnyway')}
                  </button>
                </div>
              )}

              <div className="flex gap-2 pt-2 border-t border-border-subtle">
                <button
                  type="button"
                  onClick={onGoToMembers}
                  className="flex-1 min-h-[42px] rounded-md bg-abyssal px-4 text-xs font-semibold text-white hover:bg-abyssal-soft"
                >
                  {t(lang, 'goToMembersTab')}
                </button>
                <button
                  type="button"
                  onClick={onBackToApp}
                  className="min-h-[42px] rounded-md border border-border-subtle px-4 text-xs font-semibold text-abyssal hover:bg-surface-muted"
                >
                  Kembali ke Aplikasi
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
