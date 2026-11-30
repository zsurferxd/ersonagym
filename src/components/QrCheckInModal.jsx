import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  Search,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react'
import { formatDate, formatDateTime } from '../utils/formatters'
import { t } from '../utils/i18n'

export default function QrCheckInModal({
  lang = 'id',
  members = [],
  onClose,
  onRecordVisit,
}) {
  const [inputCode, setInputCode] = useState('')
  const [result, setResult] = useState(null)
  const [pendingCheckIn, setPendingCheckIn] = useState(null)
  const [cameraActive, setCameraActive] = useState(false)
  const [cameraError, setCameraError] = useState('')
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const inputRef = useRef(null)

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
    setCameraActive(false)
  }

  const handleClose = () => {
    stopCamera()
    onClose()
  }

  useEffect(() => {
    const focusTimer = setTimeout(() => inputRef.current?.focus(), 60)
    const onKey = (e) => {
      if (e.key === 'Escape') handleClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      clearTimeout(focusTimer)
      window.removeEventListener('keydown', onKey)
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop())
        streamRef.current = null
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!cameraActive || typeof window === 'undefined') return undefined
    let cancelled = false
    let rafId = null

    const startScan = async () => {
      if (!('BarcodeDetector' in window)) {
        setCameraError(t(lang, 'cameraUnsupported'))
        setCameraActive(false)
        return
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        })
        if (cancelled) {
          stream.getTracks().forEach((tr) => tr.stop())
          return
        }
        streamRef.current = stream
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await videoRef.current.play()
        }
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] })
        const tick = async () => {
          if (cancelled || !videoRef.current) return
          try {
            if (videoRef.current.readyState >= 2) {
              const codes = await detector.detect(videoRef.current)
              if (codes.length > 0 && codes[0].rawValue) {
                const scannedValue = codes[0].rawValue
                const res = onRecordVisit(scannedValue, { method: 'qr' })
                setResult(res)
                setInputCode('')
                stopCamera()
                return
              }
            }
          } catch {
            // Continue scanning frames
          }
          rafId = requestAnimationFrame(tick)
        }
        rafId = requestAnimationFrame(tick)
      } catch {
        setCameraError(t(lang, 'cameraPermissionDenied'))
        setCameraActive(false)
      }
    }

    startScan()
    return () => {
      cancelled = true
      if (rafId) cancelAnimationFrame(rafId)
      stopCamera()
    }
  }, [cameraActive, lang, onRecordVisit])

  const matchingMembers = useMemo(() => {
    const q = inputCode.trim().toLowerCase()
    if (q.includes('http://') || q.includes('https://') || q.startsWith('/?')) {
      return []
    }
    if (!q) {
      return members.slice(0, 12)
    }
    return members
      .filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          m.memberCode.toLowerCase().includes(q) ||
          (m.phone || '').toLowerCase().includes(q)
      )
      .slice(0, 12)
  }, [inputCode, members])

  const resolveMemberFromInput = (raw) => {
    const trimmed = String(raw || '').trim()
    if (!trimmed) return null
    let targetCode = trimmed
    try {
      if (trimmed.includes('http://') || trimmed.includes('https://') || trimmed.startsWith('/?')) {
        const url = new URL(trimmed, 'https://ersonagym.local')
        const fromParam = url.searchParams.get('checkin') || url.searchParams.get('card')
        if (fromParam) targetCode = fromParam.trim()
      }
    } catch {
      // Fallback
    }
    const lower = targetCode.toLowerCase()
    return (
      members.find((m) => m.id === targetCode || m.memberCode.toLowerCase() === lower) ||
      null
    )
  }

  const handleSelectMember = (member) => {
    setResult(null)
    setPendingCheckIn({ member, method: 'manual' })
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    const raw = inputCode.trim()
    if (!raw) return
    const isUrl = raw.includes('http://') || raw.includes('https://') || raw.startsWith('/?')
    const exactMatch = resolveMemberFromInput(raw)
    const matched = exactMatch || (!isUrl ? matchingMembers[0] : null)
    if (!matched) {
      setResult({ status: 'not_found', member: null, visit: null })
      setInputCode('')
      return
    }
    setResult(null)
    setPendingCheckIn({
      member: matched,
      method: isUrl || exactMatch ? 'qr' : 'manual',
    })
    setInputCode('')
  }

  const handleConfirmPending = () => {
    if (!pendingCheckIn) return
    const res = onRecordVisit(pendingCheckIn.member.id, {
      method: pendingCheckIn.method,
      force: pendingCheckIn.member.status === 'expired',
    })
    setResult(res)
    setPendingCheckIn(null)
    inputRef.current?.focus()
  }

  const handleForceCheckIn = () => {
    if (!result?.member) return
    const res = onRecordVisit(result.member.id, { method: 'manual', force: true })
    setResult(res)
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-checkin-modal-title"
      onClick={handleClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-[#E4E4E7] bg-white p-5 shadow-xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-3">
          <div className="flex items-center gap-2">
            <UserCheck className="h-5 w-5 text-[#A84805]" aria-hidden="true" />
            <h2 id="qr-checkin-modal-title" className="text-base font-bold text-[#121512]">
              {t(lang, 'recordVisitModalTitle')}
            </h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label={t(lang, 'close')}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#52525B] hover:bg-[#F4F4F5]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <p className="mt-3 text-xs text-[#52525B]">{t(lang, 'recordVisitModalHint')}</p>

        <form onSubmit={handleSubmit} className="mt-3 space-y-3">
          <div>
            <label htmlFor="qr-code-input" className="mb-1 block text-xs font-medium text-[#52525B]">
              {t(lang, 'memberNameCodeOrQr')}
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#71717A]"
                  aria-hidden="true"
                />
                <input
                  ref={inputRef}
                  id="qr-code-input"
                  type="text"
                  value={inputCode}
                  onChange={(e) => setInputCode(e.target.value)}
                  placeholder="Budi / ERS-001"
                  className="min-h-[44px] w-full rounded-lg border border-[#E4E4E7] bg-[#FBFBFA] pr-3 pl-9 text-sm text-[#121512] focus:border-[#A84805] focus:bg-white focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-lg bg-[#A84805] px-4 text-sm font-semibold text-white hover:bg-[#8C3B03]"
              >
                {t(lang, 'recordCheckIn')}
              </button>
            </div>
          </div>

          {matchingMembers.length > 0 && (
            <ul className="max-h-64 divide-y divide-[#E4E4E7] overflow-y-auto rounded-lg border border-[#E4E4E7] bg-[#FBFBFA]">
              {matchingMembers.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    onClick={() => handleSelectMember(m)}
                    className="flex min-h-[44px] w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-white"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[#121512]">{m.name}</p>
                      <p className="font-mono text-[11px] text-[#52525B]">{m.memberCode}</p>
                    </div>
                    <span
                      className={`shrink-0 rounded border px-2 py-0.5 text-[11px] font-medium ${
                        m.status === 'expired'
                          ? 'border-red-200 bg-red-50 text-red-800'
                          : m.status === 'hampir_habis'
                            ? 'border-[#F3D9C4] bg-[#FFF7ED] text-[#A84805]'
                            : 'border-[#E4E4E7] bg-white text-[#15803D]'
                      }`}
                    >
                      {m.status === 'expired'
                        ? t(lang, 'expired')
                        : m.status === 'hampir_habis'
                          ? t(lang, 'expiringSoon')
                          : t(lang, 'active')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <button
            type="button"
            onClick={() => {
              setCameraError('')
              setCameraActive((prev) => !prev)
            }}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-[#E4E4E7] bg-white px-4 text-xs font-semibold text-[#121512] hover:bg-[#F4F4F5]"
          >
            <Camera className="h-4 w-4 text-[#A84805]" aria-hidden="true" />
            <span>{cameraActive ? t(lang, 'stopCameraScan') : t(lang, 'startCameraScan')}</span>
          </button>
        </form>

        {cameraError && (
          <p className="mt-3 rounded-lg border border-[#F3D9C4] bg-[#FFF7ED] p-3 text-xs text-[#A84805]">
            {cameraError}
          </p>
        )}

        {cameraActive && (
          <div className="mt-3 overflow-hidden rounded-xl border border-[#E4E4E7] bg-[#121512]">
            <video ref={videoRef} className="aspect-video w-full object-cover" muted playsInline />
          </div>
        )}

        {result && (
          <div className="mt-4">
            {(result.status === 'checked_in' || result.status === 'already_checked_in') && (
              <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-3.5">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#15803D]" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-[#15803D]">
                      {result.status === 'already_checked_in'
                        ? t(lang, 'alreadyCheckedInRecently')
                        : t(lang, 'checkInRecorded')}
                    </p>
                    <p className="mt-0.5 text-xs font-semibold text-[#121512]">
                      {result.member.name} ({result.member.memberCode})
                    </p>
                    <p className="mt-1 flex items-center gap-1 text-xs text-[#166534] tabular-nums">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{formatDateTime(result.visit?.visitedAt)}</span>
                    </p>
                  </div>
                </div>
              </div>
            )}

            {result.status === 'expired' && (
              <div className="space-y-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#B91C1C]" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-[#B91C1C]">
                      {t(lang, 'membershipExpiredWarning')}
                    </p>
                    <p className="mt-0.5 text-xs font-semibold text-[#121512]">
                      {result.member.name} ({result.member.memberCode})
                    </p>
                    <p className="mt-0.5 text-xs text-[#991B1B]">
                      {t(lang, 'activePeriod')}: {formatDate(result.member.endDate)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleForceCheckIn}
                  className="inline-flex min-h-[44px] w-full items-center justify-center rounded-lg border border-[#FECACA] bg-white px-3 text-xs font-semibold text-[#B91C1C] hover:bg-red-50"
                >
                  {t(lang, 'recordVisitAnyway')}
                </button>
              </div>
            )}

            {result.status === 'not_found' && (
              <div className="flex items-center gap-2.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-xs font-semibold text-[#B91C1C]">
                <XCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>{t(lang, 'memberNotFound')}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Pop-up Konfirmasi Catat Kunjungan */}
      {pendingCheckIn && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-checkin-title"
          onClick={() => setPendingCheckIn(null)}
        >
          <div
            className="w-full max-w-sm rounded-xl border border-[#E4E4E7] bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="confirm-checkin-title" className="text-base font-bold text-[#121512]">
              {t(lang, 'confirmCheckInTitle')}
            </h3>
            <div className="mt-3 rounded-xl border border-[#E4E4E7] bg-[#FBFBFA] p-3.5">
              <p className="font-mono text-xs font-semibold text-[#A84805]">
                {pendingCheckIn.member.memberCode}
              </p>
              <p className="mt-0.5 text-sm font-bold text-[#121512]">
                {pendingCheckIn.member.name}
              </p>
              <p className="mt-1 text-xs text-[#52525B] tabular-nums">
                {t(lang, 'activePeriod')}: {formatDate(pendingCheckIn.member.endDate)}
              </p>
              {pendingCheckIn.member.status === 'expired' && (
                <p className="mt-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-2.5 py-1.5 text-xs font-semibold text-[#B91C1C]">
                  {t(lang, 'membershipExpiredWarning')}
                </p>
              )}
            </div>
            <div className="mt-4 flex gap-2.5">
              <button
                type="button"
                onClick={() => setPendingCheckIn(null)}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-lg border border-[#E4E4E7] bg-white px-4 text-sm font-semibold text-[#121512] hover:bg-[#F4F4F5]"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="button"
                onClick={handleConfirmPending}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-lg bg-[#A84805] px-4 text-sm font-semibold text-white hover:bg-[#8C3B03]"
              >
                {t(lang, 'confirmCheckInBtn')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
