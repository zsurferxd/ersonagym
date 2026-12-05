import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { convertImageToWebP } from '../utils/imageConverter'
import { t } from '../utils/i18n'
import { MediaImage } from './MediaImage'
import { QrisProofViewer } from './QrisProofViewer'

export function QrisProofUpload({
  value,
  onChange,
  label,
  lang = 'id',
  maxWidth = 960,
  compact = false,
  enableCamera = false,
  zoomable = false,
  idPrefix = 'proof',
}) {
  const inputRef = useRef(null)
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const fallbackId = useId()
  const inputId = `${idPrefix}-${fallbackId}`

  const [processing, setProcessing] = useState(false)
  const [cameraOpen, setCameraOpen] = useState(false)
  const [cameraReady, setCameraReady] = useState(false)
  const [facingMode, setFacingMode] = useState('user')
  const [error, setError] = useState('')
  const [previewOpen, setPreviewOpen] = useState(false)

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
  }, [])

  const openCamera = useCallback((nextMode = facingMode) => {
    setError('')
    setCameraReady(false)
    setFacingMode(nextMode)
    setCameraOpen(true)
  }, [facingMode])

  const closeCamera = useCallback(() => {
    stopCameraStream()
    setCameraReady(false)
    setCameraOpen(false)
  }, [stopCameraStream])

  useEffect(() => {
    if (!cameraOpen) return undefined

    let cancelled = false

    const startCamera = async () => {
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          throw new Error('Browser tidak mendukung akses kamera langsung.')
        }
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((track) => track.stop())
          streamRef.current = null
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode,
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
          audio: false,
        })
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop())
          return
        }
        streamRef.current = stream
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await videoRef.current.play()
          setCameraReady(true)
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err?.message ||
              'Kamera tidak dapat diakses. Pastikan izin kamera aktif atau gunakan Pilih File.'
          )
          setCameraOpen(false)
        }
      }
    }

    startCamera()

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation?.()
        closeCamera()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)

    return () => {
      cancelled = true
      window.removeEventListener('keydown', onKeyDown, true)
      stopCameraStream()
    }
  }, [cameraOpen, facingMode, closeCamera, stopCameraStream])

  const handleFile = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setError('')
    setProcessing(true)
    try {
      const webpDataUrl = await convertImageToWebP(file, maxWidth, 0.82)
      onChange(webpDataUrl)
    } catch (err) {
      setError(err.message || 'Gagal memproses gambar.')
    } finally {
      setProcessing(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  const handleSnapCamera = async () => {
    const video = videoRef.current
    if (!video || !video.videoWidth || !video.videoHeight) return

    setError('')
    setProcessing(true)
    try {
      const canvas = document.createElement('canvas')
      canvas.width = video.videoWidth
      canvas.height = video.videoHeight
      const ctx = canvas.getContext('2d')
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)

      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob(
          (result) => (result ? resolve(result) : reject(new Error('Gagal mengambil frame kamera.'))),
          'image/jpeg',
          0.92
        )
      })
      const file = new File([blob], `camera-${Date.now()}.jpg`, { type: 'image/jpeg' })
      const webpDataUrl = await convertImageToWebP(file, maxWidth, 0.82)
      onChange(webpDataUrl)
      closeCamera()
    } catch (err) {
      setError(err.message || 'Gagal mengambil foto dari kamera.')
    } finally {
      setProcessing(false)
    }
  }

  return (
    <div className="space-y-1.5">
      {label ? (
        <label htmlFor={inputId} className="block text-xs font-semibold text-abyssal">
          {label}
        </label>
      ) : null}

      <input
        id={inputId}
        ref={inputRef}
        type="file"
        accept="image/*"
        onChange={handleFile}
        className="sr-only"
      />

      {value ? (
        <div className="flex flex-wrap items-center gap-3 rounded-md border border-border-subtle bg-canvas p-2.5">
          <MediaImage
            src={value}
            alt={label || 'Preview foto'}
            width={compact ? 44 : 56}
            height={compact ? 44 : 56}
            className={`${compact ? 'h-11 w-11' : 'h-14 w-14'} shrink-0 rounded object-cover border border-border-subtle bg-white`}
          />
          <div className="flex-1 min-w-[120px]">
            <p className="text-xs font-semibold text-signal-success">{t(lang, 'proofSaved')}</p>
            <p className="text-xs text-ink-muted">WebP terkompresi</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {zoomable ? (
              <button
                type="button"
                onClick={() => setPreviewOpen(true)}
                className="min-h-11 rounded-md border border-brand-border bg-brand-tint px-2.5 text-xs font-semibold text-brand-primary-hover hover:bg-surface-muted"
              >
                Lihat bukti
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={processing}
              className="min-h-[36px] rounded border border-border-subtle bg-white px-2.5 text-xs font-semibold text-abyssal hover:bg-surface-muted disabled:opacity-60"
            >
              {enableCamera ? 'Pilih File' : 'Ganti'}
            </button>
            {enableCamera ? (
              <button
                type="button"
                onClick={() => openCamera(facingMode)}
                disabled={processing}
                className="min-h-[36px] rounded border border-brand-border bg-brand-tint px-2.5 text-xs font-semibold text-brand-primary-hover hover:bg-teal-100 disabled:opacity-60"
              >
                Kamera
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => onChange(null)}
              disabled={processing}
              className="min-h-[36px] rounded border border-red-200 bg-white px-2.5 text-xs font-semibold text-signal-danger hover:bg-red-50 disabled:opacity-60"
            >
              {t(lang, 'remove')}
            </button>
          </div>
        </div>
      ) : enableCamera ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={processing}
            className="min-h-[44px] rounded-md border border-dashed border-border-subtle bg-canvas px-3 py-2 text-left text-xs font-semibold text-abyssal hover:border-brand-primary hover:bg-brand-tint transition-colors flex items-center justify-between gap-2 disabled:opacity-60"
          >
            <span>{processing ? t(lang, 'processingPhoto') : 'Pilih File Gambar'}</span>
            <span className="rounded bg-white px-2 py-0.5 text-[10px] font-mono font-semibold text-ink-muted border border-border-subtle">
              FILE
            </span>
          </button>

          <button
            type="button"
            onClick={() => openCamera(facingMode)}
            disabled={processing}
            className="min-h-[44px] rounded-md border border-brand-border bg-brand-tint px-3 py-2 text-left text-xs font-semibold text-brand-primary-hover hover:bg-teal-100 transition-colors flex items-center justify-between gap-2 disabled:opacity-60"
          >
            <span>Buka Kamera (Foto Langsung)</span>
            <span className="rounded bg-white px-2 py-0.5 text-[10px] font-mono font-semibold text-brand-primary-hover border border-brand-border">
              KAMERA
            </span>
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={processing}
          className="w-full min-h-[44px] rounded-md border border-dashed border-border-subtle bg-canvas px-3 py-2.5 text-left text-xs font-semibold text-ink-muted hover:border-brand-primary hover:bg-brand-tint hover:text-brand-primary-hover transition-colors flex items-center justify-between gap-2 disabled:opacity-60"
        >
          <span>{processing ? t(lang, 'processingPhoto') : label || t(lang, 'uploadQrisPhoto')}</span>
          <span className="rounded bg-white px-2 py-0.5 text-[11px] font-mono font-semibold text-abyssal border border-border-subtle">
            WEBP
          </span>
        </button>
      )}

      {error ? <p className="text-xs font-medium text-signal-danger">{error}</p> : null}

      {value && previewOpen ? (
        <QrisProofViewer src={value} title="Pratinjau bukti QRIS" onClose={() => setPreviewOpen(false)} />
      ) : null}

      {cameraOpen ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
          <button
            type="button"
            aria-label={t(lang, 'close')}
            onClick={closeCamera}
            className="fixed inset-0 bg-abyssal/70 cursor-default"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${fallbackId}-cam-title`}
            className="relative z-10 w-full max-w-md overflow-hidden rounded-lg border border-border-subtle bg-surface shadow-xl"
          >
            <header className="flex items-center justify-between border-b border-border-subtle px-4 py-3">
              <h3 id={`${fallbackId}-cam-title`} className="text-sm font-bold text-abyssal">
                Ambil Foto Langsung
              </h3>
              <button
                type="button"
                onClick={closeCamera}
                className="min-h-[34px] min-w-[34px] rounded border border-border-subtle text-xs font-bold text-ink-muted hover:text-abyssal"
              >
                ×
              </button>
            </header>

            <div className="p-4 space-y-3">
              <div className="relative aspect-[4/3] w-full overflow-hidden rounded-md bg-abyssal border border-border-subtle flex items-center justify-center">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="h-full w-full object-cover"
                />
                {!cameraReady ? (
                  <p className="absolute text-xs font-medium text-white bg-abyssal/70 px-3 py-1.5 rounded">
                    Menyiapkan kamera...
                  </p>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => openCamera(facingMode === 'user' ? 'environment' : 'user')}
                  className="min-h-[38px] rounded-md border border-border-subtle bg-surface px-3 text-xs font-semibold text-abyssal hover:bg-surface-muted"
                >
                  Ganti Kamera ({facingMode === 'user' ? 'Depan' : 'Belakang'})
                </button>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={closeCamera}
                    className="min-h-[38px] rounded-md border border-border-subtle bg-surface px-3 text-xs font-semibold text-abyssal hover:bg-surface-muted"
                  >
                    {t(lang, 'cancel')}
                  </button>
                  <button
                    type="button"
                    disabled={!cameraReady || processing}
                    onClick={handleSnapCamera}
                    className="min-h-[38px] rounded-md bg-brand-primary px-4 text-xs font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
                  >
                    {processing ? t(lang, 'processingPhoto') : 'Ambil Foto'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
