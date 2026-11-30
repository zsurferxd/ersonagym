import { QRCodeSVG } from 'qrcode.react'
import { daysRemaining, formatDate } from '../utils/formatters'

export function getMemberCardUrl(memberCode) {
  if (typeof window === 'undefined') return `/?card=${memberCode}`
  return `${window.location.origin}/?card=${encodeURIComponent(memberCode)}`
}

export function getMemberCheckInUrl(memberCode) {
  if (typeof window === 'undefined') return `/?checkin=${memberCode}`
  return `${window.location.origin}/?checkin=${encodeURIComponent(memberCode)}`
}

export default function MemberCard({ member }) {
  const left = daysRemaining(member.endDate)
  const checkInUrl = getMemberCheckInUrl(member.memberCode)
  const initials = String(member.name || 'M')
    .split(' ')
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase()

  const statusText =
    member.status === 'expired'
      ? 'Expired'
      : member.status === 'hampir_habis'
        ? 'Hampir Habis'
        : 'Aktif'

  const statusDot =
    member.status === 'expired'
      ? 'bg-[#B91C1C]'
      : member.status === 'hampir_habis'
        ? 'bg-[#D06512]'
        : 'bg-[#15803D]'

  return (
    <div className="mx-auto flex aspect-[3/4] w-full max-w-[300px] flex-col justify-between overflow-hidden rounded-2xl border border-[#E4E4E7] bg-white shadow-sm">
      {/* Top Obsidian Header */}
      <div className="flex items-center justify-between bg-[#121512] px-4 py-3 text-white">
        <div className="flex items-center gap-2">
          <img src="/logo.svg" alt="Ersona Gym" className="h-6 w-6" />
          <span className="text-sm font-bold tracking-tight">Ersona Gym</span>
        </div>
        <span className="font-mono text-xs font-semibold text-[#D06512] tabular-nums">
          {member.memberCode}
        </span>
      </div>

      {/* Member Photo & Identity */}
      <div className="flex flex-1 flex-col items-center justify-center px-4 pt-3 text-center">
        {member.photoWebp ? (
          <img
            src={member.photoWebp}
            alt={member.name}
            className="h-20 w-20 rounded-xl border border-[#E4E4E7] object-cover"
          />
        ) : (
          <div className="flex h-20 w-20 items-center justify-center rounded-xl border border-[#E4E4E7] bg-[#F4F4F5] text-lg font-bold text-[#121512]">
            {initials}
          </div>
        )}

        <h3 className="mt-2.5 text-base font-bold text-[#121512]">{member.name}</h3>
        <div className="mt-1 inline-flex items-center gap-1.5 rounded-md border border-[#E4E4E7] bg-[#FBFBFA] px-2.5 py-0.5 text-xs font-semibold text-[#121512]">
          <span className={`h-1.5 w-1.5 rounded-full ${statusDot}`} aria-hidden="true" />
          <span>{statusText}</span>
        </div>

        <p className="mt-2 text-xs text-[#52525B] tabular-nums">
          {formatDate(member.startDate)} - {formatDate(member.endDate)}
        </p>
        <p className="mt-0.5 text-xs font-semibold text-[#121512] tabular-nums">
          {left < 0
            ? `${Math.abs(left)} hari lalu`
            : left === 0
              ? 'Berakhir hari ini'
              : `Sisa ${left} hari`}
        </p>
      </div>

      {/* Scannable QR Code */}
      <div className="flex flex-col items-center border-t border-[#E4E4E7] bg-[#FBFBFA] px-4 py-3">
        <div className="rounded-lg border border-[#E4E4E7] bg-white p-2">
          <QRCodeSVG value={checkInUrl} size={84} level="M" />
        </div>
        <p className="mt-1.5 font-mono text-[10px] text-[#52525B]">
          Scan QR untuk catat kunjungan
        </p>
      </div>
    </div>
  )
}
