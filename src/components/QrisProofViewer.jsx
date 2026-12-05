import { useEffect, useId, useRef, useState } from 'react'
import { MediaImage } from './MediaImage'

export function QrisProofViewer({ src, title, onClose }) {
  const titleId = useId()
  const dialogRef = useRef(null)
  const [expanded, setExpanded] = useState(false)
  const [zoom, setZoom] = useState(100)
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
          aria-label="Gambar bukti QRIS"
          tabIndex={zoom > 100 ? 0 : undefined}
          className="min-h-0 flex-1 overflow-auto overscroll-contain border-y border-border-subtle bg-canvas focus-visible:-outline-offset-2"
        >
          <div style={{ width: `${zoom}%`, height: `${zoom}%` }}>
            <MediaImage src={src} alt={title} className="h-full w-full object-contain" />
          </div>
        </div>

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
