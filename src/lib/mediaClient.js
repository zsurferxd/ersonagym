import { convertImageToWebP } from '../utils/imageConverter'
import { MEDIA_WORKER_URL, supabase } from './supabase'

function dataUrlToBlob(dataUrl) {
  const [header, base64] = String(dataUrl).split(',')
  const mimeMatch = header?.match(/data:([^;]+);base64/i)
  const mime = mimeMatch ? mimeMatch[1] : 'image/webp'
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return new Blob([bytes], { type: mime })
}

async function getAccessToken() {
  const {
    data: { session },
  } = await supabase.auth.getSession()
  if (!session?.access_token) {
    throw new Error('Sesi login tidak ditemukan. Silakan login ulang.')
  }
  return session.access_token
}

/**
 * Uploads a File or WebP Data URL to Cloudflare R2 through the JWT-verified Worker.
 * Passes through an already-uploaded URL untouched.
 */
export async function uploadWebpToR2(input, folder = 'qris') {
  if (!input) return null
  if (typeof input === 'string' && /^https?:\/\//i.test(input)) {
    return input
  }

  let webpDataUrl = input
  if (input instanceof File || input instanceof Blob) {
    webpDataUrl = await convertImageToWebP(input, folder === 'members' ? 600 : 960, 0.85)
  }

  const blob = dataUrlToBlob(webpDataUrl)
  const token = await getAccessToken()

  const res = await fetch(`${MEDIA_WORKER_URL}/upload?folder=${encodeURIComponent(folder)}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'image/webp',
    },
    body: blob,
  })

  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data?.url) {
    throw new Error(data?.error || 'Gagal mengunggah gambar ke Cloudflare R2.')
  }
  return data.url
}

/**
 * Uploads up to 3 payment proofs (WebP data URLs joined by newline) and
 * returns the resulting URLs joined by newline, or null when there are none.
 */
export async function uploadPaymentProofs(input) {
  const list = (Array.isArray(input) ? input : String(input || '').split('\n'))
    .map((item) => String(item || '').trim())
    .filter(Boolean)
    .slice(0, 3)
  if (list.length === 0) return null
  const urls = await Promise.all(list.map((item) => uploadWebpToR2(item, 'qris')))
  return urls.join('\n')
}

export function isProtectedQrisMediaUrl(url) {
  if (typeof url !== 'string') return false
  return (
    url.startsWith(`${MEDIA_WORKER_URL}/media/qris/`) ||
    url.startsWith(`${MEDIA_WORKER_URL}/media/receipts/`)
  )
}

export async function fetchProtectedMediaBlobUrl(url) {
  const token = await getAccessToken()
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  })
  if (!res.ok) {
    throw new Error('Gagal memuat gambar bukti.')
  }
  const blob = await res.blob()
  return URL.createObjectURL(blob)
}
