import { QRCodeSVG } from 'qrcode.react'
import { getPublicMemberCardUrl } from '../utils/domainRouter'
import { daysRemaining, formatDate } from '../utils/formatters'
import { t } from '../utils/i18n'

function getInitials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'CG'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
}

/**
 * Digital membership pass for Costa Gym.
 * Privacy guarantee: never displays phone numbers or internal staff notes.
 */
export function MemberCard({ member, lang = 'id' }) {
  if (!member) return null

  const qrPayload = getPublicMemberCardUrl(member.cardToken || member.memberCode || '')
  const rem = daysRemaining(member.endDate)
  const isExpired = member.status === 'expired'
  const isExpiring = member.status === 'hampir_habis'

  const statusBadge = isExpired
    ? {
        label: 'EXPIRED',
        cls: 'bg-red-50 text-[#B91C1C] border border-red-200',
      }
    : isExpiring
      ? {
          label: lang === 'en' ? 'EXPIRING SOON' : 'HAMPIR HABIS',
          cls: 'bg-[#FEF3C7] text-[#92400E] border border-amber-300',
        }
      : {
          label: lang === 'en' ? 'ACTIVE' : 'AKTIF',
          cls: 'bg-[#F0FDF4] text-[#15803D] border border-emerald-200',
        }

  const remainingLabel = isExpired
    ? `${Math.abs(rem)} ${t(lang, 'daysAgo')}`
    : rem === 0
      ? t(lang, 'endsToday')
      : `${rem} ${t(lang, 'days')}`

  return (
    <article className="mx-auto w-full max-w-[360px] overflow-hidden rounded-lg border border-border-subtle bg-surface shadow-sm">
      <header className="flex items-center justify-between bg-abyssal px-5 py-4 text-white">
        <div>
          <p className="text-sm font-extrabold tracking-[0.16em] uppercase">COSTA GYM</p>
          <p className="text-[11px] font-medium tracking-wider text-slate-300 uppercase mt-0.5">
            Member Pass
          </p>
        </div>
        <span className="rounded bg-abyssal-soft px-2.5 py-1 font-mono text-xs font-semibold text-white border border-white/15 tabular-nums">
          {member.memberCode}
        </span>
      </header>

      <div className="p-5 space-y-5">
        <div className="flex items-center gap-3.5">
          {member.photoUrl ? (
            <img
              src={member.photoUrl}
              alt={member.name}
              width={64}
              height={64}
              className="h-16 w-16 shrink-0 rounded-md object-cover border border-border-subtle bg-canvas"
            />
          ) : (
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-md border border-border-subtle bg-surface-muted font-mono text-lg font-bold text-abyssal">
              {getInitials(member.name)}
            </div>
          )}

          <div className="min-w-0 flex-1 space-y-1.5">
            <h2 className="truncate text-lg font-bold text-abyssal leading-snug">{member.name}</h2>
            <span
              className={`inline-flex items-center rounded px-2 py-0.5 text-[11px] font-bold tracking-wide ${statusBadge.cls}`}
            >
              {statusBadge.label}
            </span>
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-3 rounded-md border border-border-subtle bg-canvas p-3 text-xs">
          <div>
            <dt className="text-ink-muted font-medium">{t(lang, 'activeFrom')}</dt>
            <dd className="mt-0.5 font-mono font-semibold text-abyssal tabular-nums">
              {formatDate(member.startDate)}
            </dd>
          </div>
          <div>
            <dt className="text-ink-muted font-medium">{t(lang, 'endsOn')}</dt>
            <dd className="mt-0.5 font-mono font-semibold text-abyssal tabular-nums">
              {formatDate(member.endDate)}
            </dd>
          </div>
          <div className="col-span-2 flex items-center justify-between border-t border-border-subtle pt-2">
            <dt className="text-ink-muted font-medium">{t(lang, 'remainingDays')}</dt>
            <dd className="font-mono font-bold text-abyssal tabular-nums">{remainingLabel}</dd>
          </div>
        </dl>

        <div className="flex flex-col items-center justify-center rounded-md border border-border-subtle bg-white p-4">
          <QRCodeSVG
            value={qrPayload}
            size={180}
            bgColor="#FFFFFF"
            fgColor="#0B2B33"
            level="M"
            marginSize={2}
            title={`QR ${member.memberCode}`}
          />
          <p className="mt-2.5 text-center text-xs font-medium text-ink-muted">
            {t(lang, 'showCardHint')}
          </p>
        </div>
      </div>
    </article>
  )
}
