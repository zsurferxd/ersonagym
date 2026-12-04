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
