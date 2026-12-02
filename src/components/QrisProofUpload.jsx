import { useId, useRef, useState } from 'react'
import { convertImageToWebP } from '../utils/imageConverter'
import { t } from '../utils/i18n'
import { MediaImage } from './MediaImage'

export function QrisProofUpload({
  value,
  onChange,
  label,
  lang = 'id',
  maxWidth = 960,
  compact = false,
  idPrefix = 'proof',
}) {
  const inputRef = useRef(null)
  const fallbackId = useId()
  const inputId = `${idPrefix}-${fallbackId}`
  const [processing, setProcessing] = useState(false)
  const [error, setError] = useState('')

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
        <div className="flex items-center gap-3 rounded-md border border-border-subtle bg-canvas p-2.5">
          <MediaImage
            src={value}
            alt={label || 'Preview foto'}
            width={compact ? 44 : 56}
            height={compact ? 44 : 56}
            className={`${compact ? 'h-11 w-11' : 'h-14 w-14'} shrink-0 rounded object-cover border border-border-subtle bg-white`}
          />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold text-signal-success">{t(lang, 'proofSaved')}</p>
            <p className="text-xs text-ink-muted">WebP terkompresi</p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={processing}
              className="min-h-[36px] rounded border border-border-subtle bg-white px-2.5 text-xs font-semibold text-abyssal hover:bg-surface-muted disabled:opacity-60"
            >
              Ganti
            </button>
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
    </div>
  )
}
