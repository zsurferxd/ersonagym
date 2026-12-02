import { useEffect, useState } from 'react'
import { fetchProtectedMediaBlobUrl, isProtectedQrisMediaUrl } from '../lib/mediaClient'

/**
 * Renders either a public image URL directly or fetches JWT-protected
 * Cloudflare R2 QRIS proof images into a temporary Blob URL.
 */
export function MediaImage({ src, alt, width, height, className = '' }) {
  const isProtected = isProtectedQrisMediaUrl(src)
  const [blobState, setBlobState] = useState(() => ({
    source: null,
    blobUrl: null,
    failed: false,
  }))

  useEffect(() => {
    if (!src || !isProtected) return undefined

    let active = true
    let createdUrl = null

    fetchProtectedMediaBlobUrl(src)
      .then((objectUrl) => {
        createdUrl = objectUrl
        if (active) {
          setBlobState({ source: src, blobUrl: objectUrl, failed: false })
        } else {
          URL.revokeObjectURL(objectUrl)
        }
      })
      .catch(() => {
        if (active) {
          setBlobState({ source: src, blobUrl: null, failed: true })
        }
      })

    return () => {
      active = false
      if (createdUrl) URL.revokeObjectURL(createdUrl)
    }
  }, [src, isProtected])

  const resolvedSrc = !isProtected ? src : blobState.source === src ? blobState.blobUrl : null
  const isLoading = Boolean(src) && isProtected && blobState.source !== src && !blobState.failed
  const hasFailed = Boolean(src) && isProtected && blobState.source === src && blobState.failed

  if (!src) return null

  if (hasFailed) {
    return (
      <div
        className={`flex items-center justify-center rounded-md border border-border-subtle bg-canvas text-xs text-ink-muted ${className}`}
        style={width && height ? { width, height } : undefined}
      >
        Foto tidak tersedia
      </div>
    )
  }

  if (isLoading || !resolvedSrc) {
    return (
      <div
        className={`flex items-center justify-center rounded-md border border-border-subtle bg-surface-muted text-xs text-ink-muted ${className}`}
        style={width && height ? { width, height } : undefined}
        aria-label={alt}
      >
        Memuat...
      </div>
    )
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      width={width}
      height={height}
      className={className}
    />
  )
}
