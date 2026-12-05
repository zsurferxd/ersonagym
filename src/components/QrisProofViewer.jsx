import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { MediaImage } from './MediaImage'

export function QrisProofViewer({ src, title, onClose, initialIndex = 0 }) {
  const titleId = useId()
  const dialogRef = useRef(null)
  const [expanded, setExpanded] = useState(false)
  const [zoom, setZoom] = useState(100)
  const photos = useMemo(
    () => String(src || '').split('\n').map((item) => item.trim()).filter(Boolean),
    [src]
  )
  const [index, setIndex] = useState(initialIndex)
  const current = photos[index] || photos[0] || ''
  const controlClass = 'min-h-11 rounded-md border border-border-subtle px-3 text-xs font-semibold text-abyssal hover:bg-surface-muted disabled:opacity-50'

  useEffect(() => {
    const dialog = dialogRef.current
    dialog.showModal()
    return () => dialog.close()
  }, [])

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={event => {
        event.preventDefault()
        onClose()
      }}
      onClick={event => {
        if (event.target === event.currentTarget) onClose()
      }}
      className={`fixed inset-0 m-auto max-h-none overflow-hidden border-border-subtle bg-surface p-0 text-abyssal shadow-xl backdrop:bg-abyssal/65 ${
        expanded
          ? 'h-dvh w-full max-w-none sm:h-[calc(100dvh-2rem)] sm:w-[calc(100%-2rem)] sm:rounded-lg sm:border'
          : 'h-[min(38rem,calc(100dvh-2rem))] w-[calc(100%-2rem)] max-w-lg rounded-lg border'
      }`}
    >
      <div className={`flex h-full flex-col ${expanded ? 'pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]' : ''}`}>
        <header className="flex items-center justify-between gap-2 px-3 py-2 sm:px-4">
          <h3 id={titleId} className="min-w-0 break-words text-sm font-bold">{title}</h3>
          <button type="button" onClick={onClose} className={`${controlClass} shrink-0`}>
            Tutup
          </button>
        </header>

        <div
          role="region"
          aria-label="Gambar bukti pembayaran"
          tabIndex={zoom > 100 ? 0 : undefined}
          className="min-h-0 flex-1 overflow-auto overscroll-contain border-y border-border-subtle bg-canvas focus-visible:-outline-offset-2"
        >
          <div style={{ width: `${zoom}%`, height: `${zoom}%` }}>
            <MediaImage src={current} alt={title} className="h-full w-full object-contain" />
          </div>
        </div>

        {photos.length > 1 ? (
          <div className="flex gap-2 overflow-x-auto border-b border-border-subtle px-3 py-2 sm:px-4">
            {photos.map((photo, photoIndex) => (
              <button
                key={photoIndex}
                type="button"
                aria-label={`Lihat foto ${photoIndex + 1}`}
                aria-pressed={photoIndex === index}
                onClick={() => setIndex(photoIndex)}
                className={`shrink-0 overflow-hidden rounded border-2 ${
                  photoIndex === index ? 'border-brand-primary' : 'border-transparent opacity-70'
                }`}
              >
                <MediaImage
                  src={photo}
                  alt={`Bukti ${photoIndex + 1}`}
                  width={44}
                  height={44}
                  className="h-11 w-11 object-cover"
                />
              </button>
            ))}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4">
          <div className="flex gap-1">
            <button type="button" aria-label="Perkecil gambar" disabled={zoom === 100} onClick={() => setZoom(Math.max(100, zoom - 50))} className={`${controlClass} min-w-11`}>
              −
            </button>
            <button type="button" aria-label={`Reset zoom (${zoom}%)`} onClick={() => setZoom(100)} className={`${controlClass} min-w-16 tabular-nums`}>
              {zoom}%
            </button>
            <button type="button" aria-label="Perbesar gambar" disabled={zoom === 400} onClick={() => setZoom(Math.min(400, zoom + 50))} className={`${controlClass} min-w-11`}>
              +
            </button>
          </div>
          <button type="button" onClick={() => setExpanded(!expanded)} className={controlClass}>
            {expanded ? 'Kecilkan tampilan' : 'Perluas tampilan'}
          </button>
        </div>
      </div>
    </dialog>
  )
}
