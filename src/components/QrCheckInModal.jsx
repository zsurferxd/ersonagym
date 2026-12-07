import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { formatDate } from '../utils/formatters'
import { t } from '../utils/i18n'
import { extractMemberToken } from '../utils/scannerService'

export function QrCheckInModal({ members = [], lang = 'id', onClose, onRecordVisit }) {
  const inputId = useId()
  const [query, setQuery] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [cameraActive, setCameraActive] = useState(false)
  const [cameraError, setCameraError] = useState('')
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const mountedRef = useRef(true)

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
    if (mountedRef.current) {
      setCameraActive(false)
    }
  }

  useEffect(() => {
    mountedRef.current = true
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation?.()
        stopCamera()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      mountedRef.current = false
      window.removeEventListener('keydown', onKeyDown, true)
      stopCamera()
    }
  }, [onClose])

  const matches = useMemo(() => {
    const clean = query.trim().toLowerCase()
    if (!clean) return members.slice(0, 8)
    const token = extractMemberToken(query).toLowerCase()
    return members
      .filter(
        (m) =>
          m.name.toLowerCase().includes(clean) ||
          m.memberCode.toLowerCase().includes(clean) ||
          (m.cardToken && m.cardToken.toLowerCase() === token) ||
          m.phone.toLowerCase().includes(clean)
      )
      .slice(0, 8)
  }, [members, query])

  const handleCheckIn = async (rawTokenOrCode, method = 'manual', force = false) => {
    const clean = extractMemberToken(rawTokenOrCode)
    if (!clean) return
    setSubmitting(true)
    setError('')
    try {
      const res = await onRecordVisit(clean, { method, force })
      setResult(res)
      if (res?.status === 'recorded') {
        setQuery('')
      }
    } catch (err) {
      setError(err.message || 'Gagal mencatat kunjungan.')
    } finally {
      setSubmitting(false)
    }
  }

  const handleStartCamera = async () => {
    setCameraError('')
    if (typeof window === 'undefined' || !('BarcodeDetector' in window)) {
      setCameraError(t(lang, 'cameraUnsupported'))
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      })
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      streamRef.current = stream
      setCameraActive(true)

      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          videoRef.current.play().catch(() => {})
        }
      }, 60)

      const detector = new window.BarcodeDetector({ formats: ['qr_code'] })
      const scanFrame = async () => {
        if (!streamRef.current || !videoRef.current) return
        try {
          const codes = await detector.detect(videoRef.current)
          if (codes.length > 0 && codes[0].rawValue) {
            stopCamera()
            await handleCheckIn(codes[0].rawValue, 'qr', false)
            return
          }
        } catch {
          // Continue polling
        }
        if (streamRef.current) {
          requestAnimationFrame(scanFrame)
        }
      }
      requestAnimationFrame(scanFrame)
    } catch {
      if (mountedRef.current) {
        setCameraError(t(lang, 'cameraPermissionDenied'))
      }
      stopCamera()
    }
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    if (!query.trim()) return
    const exactMatch =
      matches.length === 1 &&
      extractMemberToken(query).toLowerCase() !== matches[0].memberCode.toLowerCase()
        ? matches[0].cardToken || matches[0].memberCode
        : query
    handleCheckIn(exactMatch, 'manual', false)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label={t(lang, 'close')}
        onClick={() => {
          stopCamera()
          onClose()
        }}
        className="fixed inset-0 bg-abyssal/50 cursor-default"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="qr-checkin-modal-title"
        className="relative z-10 w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-lg border border-border-subtle bg-surface shadow-xl"
      >
        <header className="flex items-center justify-between border-b border-border-subtle px-5 py-4">
          <div>
            <h2 id="qr-checkin-modal-title" className="text-base font-bold text-abyssal">
              {t(lang, 'recordVisitModalTitle')}
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">{t(lang, 'recordVisitModalHint')}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera()
              onClose()
            }}
            aria-label={t(lang, 'close')}
            className="min-h-[36px] min-w-[36px] rounded border border-border-subtle text-sm font-bold text-ink-muted hover:text-abyssal hover:bg-surface-muted"
          >
            ×
          </button>
        </header>

        <div className="p-5 space-y-4">
          <form onSubmit={handleSubmit} className="space-y-2">
            <label htmlFor={inputId} className="block text-xs font-semibold text-abyssal">
              {t(lang, 'memberNameCodeOrQr')}
            </label>
            <div className="flex gap-2">
              <input
                id={inputId}
                type="text"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t(lang, 'scanQrHint')}
                className="flex-1 min-h-[44px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
              />
              <button
                type="submit"
                disabled={submitting || !query.trim()}
                className="min-h-[44px] rounded-md bg-brand-primary px-4 text-xs font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
              >
                {submitting ? t(lang, 'saving') : t(lang, 'recordCheckIn')}
              </button>
            </div>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={cameraActive ? stopCamera : handleStartCamera}
              className="min-h-[38px] rounded-md border border-border-subtle bg-canvas px-3 text-xs font-semibold text-abyssal hover:bg-surface-muted"
            >
              {cameraActive ? t(lang, 'stopCameraScan') : t(lang, 'startCameraScan')}
            </button>
            <span className="text-[11px] text-ink-muted">
              Atau gunakan Scanner COM / HID USB secara langsung
            </span>
          </div>

          {cameraError ? (
            <p className="rounded border border-amber-300 bg-[#FEF3C7] px-3 py-2 text-xs text-[#92400E]">
              {cameraError}
            </p>
          ) : null}

          {cameraActive ? (
            <div className="overflow-hidden rounded-md border border-border-subtle bg-abyssal">
              <video ref={videoRef} muted playsInline className="w-full h-56 object-cover" />
            </div>
          ) : null}

          {error ? (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-semibold text-signal-danger">
              {error}
            </div>
          ) : null}

          {result ? (
            <div className="rounded-md border border-border-subtle bg-canvas p-4 space-y-2.5">
              {result.status === 'not_found' ? (
                <p className="text-sm font-bold text-signal-danger">{t(lang, 'memberNotFound')}</p>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="font-mono text-xs font-semibold text-brand-primary-hover">
                        {result.member?.memberCode}
                      </p>
                      <p className="text-sm font-bold text-abyssal">{result.member?.name}</p>
                    </div>
                    <span className="font-mono text-xs font-bold text-abyssal tabular-nums">
                      Total: {result.totalVisits}x
                    </span>
                  </div>
                  {result.status === 'recorded' ? (
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-signal-success">
                        {t(lang, 'checkInRecorded')}
                      </p>
                      {result.memberStatus === 'expired' ? (
                        <p className="text-xs font-semibold text-[#92400E]">
                          {t(lang, 'membershipExpiredWarning')}
                        </p>
                      ) : null}
                    </div>
                  ) : result.status === 'already_checked_in' ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <p className="text-xs font-semibold text-[#92400E]">
                        {t(lang, 'alreadyCheckedInRecently')}
                      </p>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <p className="text-xs font-semibold text-[#92400E]">
                        {result.status === 'belum_aktif'
                          ? 'Masa aktif member belum dimulai.'
                          : t(lang, 'membershipExpiredWarning')}
                      </p>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() =>
                          handleCheckIn(
                            result.member?.cardToken || result.member?.memberCode,
                            'manual',
                            true
                          )
                        }
                        className="min-h-[36px] rounded bg-brand-primary px-3 text-xs font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
                      >
                        {t(lang, 'recordVisitAnyway')}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          ) : null}

          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
              Pilih Member ({matches.length})
            </p>
            {matches.length === 0 ? (
              <p className="rounded border border-border-subtle bg-canvas px-3 py-3 text-xs text-ink-muted">
                {t(lang, 'memberNotFound')}
              </p>
            ) : (
              <div className="max-h-56 overflow-y-auto divide-y divide-border-subtle rounded-md border border-border-subtle">
                {matches.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    disabled={submitting}
                    onClick={() => handleCheckIn(m.cardToken || m.memberCode, 'manual', false)}
                    className="w-full px-3.5 py-2.5 text-left hover:bg-brand-tint transition-colors flex items-center justify-between gap-3 disabled:opacity-60"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-abyssal truncate">{m.name}</p>
                      <p className="font-mono text-xs text-ink-muted">
                        {m.memberCode} · {t(lang, 'endsOn')} {formatDate(m.endDate)}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded px-2 py-0.5 text-[11px] font-bold ${
                        m.status === 'expired'
                          ? 'bg-red-50 text-[#B91C1C]'
                          : m.status === 'hampir_habis'
                            ? 'bg-[#FEF3C7] text-[#92400E]'
                            : 'bg-[#F0FDF4] text-[#15803D]'
                      }`}
                    >
                      {m.status === 'expired'
                        ? t(lang, 'expired')
                        : m.status === 'hampir_habis'
                          ? t(lang, 'expiringSoon')
                          : m.status === 'belum_aktif' ? 'Belum Aktif' : t(lang, 'active')}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
