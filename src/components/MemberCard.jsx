import { QRCodeCanvas } from 'qrcode.react'
import { getPublicMemberCardUrl } from '../utils/domainRouter'
import { daysRemaining, formatDate } from '../utils/formatters'
import { t } from '../utils/i18n'

/**
 * Digital membership pass for Costa Gym.
 * Privacy guarantee: never displays member photos, phone numbers, or internal staff notes.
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
          label: 'HAMPIR HABIS',
          cls: 'bg-[#FEF3C7] text-[#92400E] border border-amber-300',
        }
      : {
          label: member.status === 'belum_aktif' ? 'BELUM AKTIF' : 'AKTIF',
          cls: 'bg-[#F0FDF4] text-[#15803D] border border-emerald-200',
        }

  const remainingLabel = isExpired
    ? t(lang, 'expired')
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

      <div className="space-y-4 p-4 sm:space-y-5 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
              Nama Member
            </p>
            <h2 className="break-words text-lg font-bold text-abyssal leading-snug">{member.name}</h2>
          </div>
          <span
            className={`shrink-0 inline-flex items-center rounded px-2.5 py-1 text-[11px] font-bold tracking-wide ${statusBadge.cls}`}
          >
            {statusBadge.label}
          </span>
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

        {isExpired ? (
          <div className="flex min-h-[220px] flex-col items-center justify-center rounded-md border border-red-200 bg-red-50/80 px-6 py-10 text-center">
            <span className="font-mono text-3xl font-extrabold tracking-[0.22em] text-[#B91C1C] uppercase">
              EXPIRED
            </span>
            <p className="mt-2.5 max-w-[240px] text-xs font-medium text-[#991B1B] leading-relaxed">
              Masa aktif membership telah berakhir. Silakan perpanjang di resepsionis untuk mengaktifkan kembali kartu.
            </p>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center rounded-md border border-abyssal/15 bg-white p-2 sm:p-4">
            <QRCodeCanvas
              value={qrPayload}
              size={228}
              bgColor="#FFFFFF"
              fgColor="#000000"
              level="M"
              marginSize={4}
              role="img"
              aria-label={`QR ${member.memberCode}`}
              className="h-auto! max-w-full [color-scheme:only_light] [forced-color-adjust:none]"
            />
            <p className="mt-3 text-center text-xs font-medium text-ink-muted">
              {t(lang, 'showCardHint')}
            </p>
          </div>
        )}
      </div>
    </article>
  )
}
