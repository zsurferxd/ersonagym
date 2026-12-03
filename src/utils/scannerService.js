let sharedAudioCtx = null

function getAudioContext() {
  if (typeof window === 'undefined') return null
  const Ctx = window.AudioContext || window.webkitAudioContext
  if (!Ctx) return null
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx()
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {})
  }
  return sharedAudioCtx
}

function playTone(ctx, freq, startOffsetSec, durationSec, type = 'sine', gainValue = 0.16) {
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffsetSec)

  gain.gain.setValueAtTime(0.001, ctx.currentTime + startOffsetSec)
  gain.gain.exponentialRampToValueAtTime(gainValue, ctx.currentTime + startOffsetSec + 0.01)
  gain.gain.exponentialRampToValueAtTime(
    0.001,
    ctx.currentTime + startOffsetSec + durationSec
  )

  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start(ctx.currentTime + startOffsetSec)
  osc.stop(ctx.currentTime + startOffsetSec + durationSec + 0.02)
}

export function playScanBeep(kind = 'success') {
  try {
    const ctx = getAudioContext()
    if (!ctx) return
    if (kind === 'success') {
      playTone(ctx, 880, 0, 0.09, 'sine', 0.18)
      playTone(ctx, 1318.5, 0.1, 0.12, 'sine', 0.18)
    } else if (kind === 'already') {
      playTone(ctx, 660, 0, 0.08, 'triangle', 0.15)
      playTone(ctx, 660, 0.12, 0.08, 'triangle', 0.15)
    } else {
      playTone(ctx, 330, 0, 0.16, 'sawtooth', 0.12)
      playTone(ctx, 246.9, 0.18, 0.2, 'sawtooth', 0.12)
    }
  } catch {
    // Ignore audio context restriction errors
  }
}

export async function requestDesktopNotificationPermission() {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported'
  }
  if (Notification.permission === 'granted') return 'granted'
  if (Notification.permission === 'denied') return 'denied'
  try {
    return await Notification.requestPermission()
  } catch {
    return 'denied'
  }
}

export function showScanDesktopNotification(scanResult) {
  if (typeof window === 'undefined' || !('Notification' in window)) return
  if (Notification.permission !== 'granted') return

  if (!scanResult || scanResult.status === 'not_found' || !scanResult.member) {
    new Notification('Costa Gym: Kartu Tidak Dikenali', {
      body: 'QR atau kode member tidak ditemukan di database Costa Gym.',
      icon: '/favicon.svg',
      tag: 'costagym-checkin',
      renotify: true,
    })
    return
  }

  const { member, status, memberStatus, totalVisits } = scanResult
  const effectiveStatus = memberStatus || member.status
  const statusText =
    effectiveStatus === 'expired'
      ? 'EXPIRED (Perlu Perpanjang)'
      : effectiveStatus === 'hampir_habis'
        ? 'HAMPIR HABIS'
        : 'AKTIF'

  const headerPrefix =
    status === 'expired'
      ? 'Membership Expired (Belum Dicatat)'
      : status === 'already_checked_in'
        ? 'Sudah Check-In Baru Saja'
        : effectiveStatus === 'expired'
          ? 'Kunjungan Dicatat (Member Expired)'
          : 'Check-In Berhasil'

  new Notification(`${headerPrefix}: ${member.name}`, {
    body: `${member.memberCode} · Status: ${statusText} · Total: ${totalVisits ?? 0}x kunjungan`,
    icon: member.photoUrl || '/favicon.svg',
    tag: 'costagym-checkin',
    renotify: true,
  })
}

export function isWebSerialSupported() {
  return typeof navigator !== 'undefined' && 'serial' in navigator
}

/**
 * Connects to a 2D QR Scanner configured in USB-COM (Virtual Serial) mode.
 * Reads newline-delimited payloads continuously without blocking UI.
 */
export async function connectSerialScanner({ onScan, onDisconnect, baudRate = 9600 }) {
  if (!isWebSerialSupported()) {
    throw new Error('Browser ini belum mendukung Web Serial API. Gunakan Chrome atau Edge di PC.')
  }

  const port = await navigator.serial.requestPort()
  await port.open({ baudRate })

  let active = true
  let reader = null
  let readableStreamClosed = null

  const decoder = new TextDecoderStream()
  readableStreamClosed = port.readable.pipeTo(decoder.writable)
  reader = decoder.readable.getReader()

  let buffer = ''
  let lastScanValue = ''
  let lastScanAt = 0

  const pump = async () => {
    try {
      while (active) {
        const { value, done } = await reader.read()
        if (done) break
        if (!value) continue

        buffer += value
        const lines = buffer.split(/[\r\n]+/)
        buffer = lines.pop() ?? ''

        for (const rawLine of lines) {
          const clean = rawLine.trim()
          if (!clean) continue
          const now = Date.now()
          if (clean === lastScanValue && now - lastScanAt < 500) continue
          lastScanValue = clean
          lastScanAt = now
          onScan?.(clean)
        }
      }
    } catch {
      // Port disconnected or read aborted
    } finally {
      if (active) {
        active = false
        onDisconnect?.()
      }
    }
  }

  pump()

  return {
    port,
    async disconnect() {
      active = false
      try {
        await reader?.cancel()
      } catch {
        // Ignore
      }
      try {
        await readableStreamClosed
      } catch {
        // Ignore
      }
      try {
        await port.close()
      } catch {
        // Ignore
      }
    },
  }
}

export function extractMemberToken(rawInput) {
  const clean = String(rawInput || '').trim()
  if (!clean) return ''
  try {
    if (clean.startsWith('http://') || clean.startsWith('https://')) {
      const url = new URL(clean)
      const pathMatch = url.pathname.match(/\/member\/([A-Za-z0-9_-]{8,64})\/?$/)
      if (pathMatch?.[1]) return pathMatch[1]
      const paramToken = url.searchParams.get('checkin') || url.searchParams.get('card')
      if (paramToken) return paramToken.trim()
    }
  } catch {
    // Fall back to string matching below
  }
  const slashMatch = clean.match(/\/member\/([A-Za-z0-9_-]{8,64})\/?$/)
  if (slashMatch?.[1]) return slashMatch[1]
  return clean
}
