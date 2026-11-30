import { getLocalDateKey, getMemberStatus } from '../utils/formatters'
import { posRepo } from './posRepo'
import { ensureSeeded } from './seedData'
import { settingsRepo } from './settingsRepo'
import { STORAGE_KEYS, generateId, readStorage, writeStorage } from './storageClient'

function nextMemberCode(members) {
  const maxNum = members.reduce((max, m) => {
    const num = parseInt(String(m.memberCode || '').replace(/\D/g, ''), 10)
    return Number.isFinite(num) && num > max ? num : max
  }, 0)
  return `ERS-${String(maxNum + 1).padStart(3, '0')}`
}

function extractMemberCode(rawInput) {
  const raw = String(rawInput || '').trim()
  if (!raw) return ''
  try {
    if (raw.includes('http://') || raw.includes('https://') || raw.startsWith('/?')) {
      const url = new URL(raw, 'https://ersonagym.local')
      const fromParam = url.searchParams.get('checkin') || url.searchParams.get('card')
      if (fromParam) return fromParam.trim()
    }
  } catch {
    // Fallback to raw string matching
  }
  return raw
}

const CHECKIN_COOLDOWN_MS = 60 * 1000

export const memberRepo = {
  getAll() {
    ensureSeeded()
    const members = readStorage(STORAGE_KEYS.MEMBERS, [])
    return members
      .map((member) => {
        const visitHistory = Array.isArray(member.visitHistory)
          ? [...member.visitHistory].sort(
              (a, b) => new Date(b.visitedAt) - new Date(a.visitedAt)
            )
          : []
        return {
          ...member,
          membershipHistory: Array.isArray(member.membershipHistory)
            ? member.membershipHistory
            : [{ startDate: member.startDate, endDate: member.endDate, months: 1, note: 'Aktif' }],
          visitHistory,
          lastVisitAt: visitHistory[0]?.visitedAt || null,
          status: getMemberStatus(member.endDate),
        }
      })
      .sort((a, b) => a.memberCode.localeCompare(b.memberCode))
  },

  getById(id) {
    return this.getAll().find((m) => m.id === id) || null
  },

  getByCode(code) {
    const target = String(code || '').trim().toLowerCase()
    return this.getAll().find((m) => m.memberCode.toLowerCase() === target) || null
  },

  getExpiringSoon(maxDays = 7) {
    return this.getAll().filter((m) => {
      if (m.status !== 'hampir_habis') return false
      const diff = Math.round(
        (new Date(m.endDate).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) /
          (1000 * 60 * 60 * 24)
      )
      return diff >= 0 && diff <= maxDays
    })
  },

  create({
    name,
    phone,
    notes = '',
    photoWebp = null,
    startDate,
    endDate,
    months = 1,
    paymentMethod,
    qrisProofWebp = null,
  }) {
    ensureSeeded()
    const members = readStorage(STORAGE_KEYS.MEMBERS, [])
    const durationMonths = Math.max(1, Number(months) || 1)
    const startIso = startDate ? new Date(startDate).toISOString() : new Date().toISOString()
    const endIso = endDate
      ? new Date(endDate).toISOString()
      : (() => {
          const d = new Date(startIso)
          d.setMonth(d.getMonth() + durationMonths)
          return d.toISOString()
        })()

    const newMember = {
      id: generateId(),
      memberCode: nextMemberCode(members),
      name: name.trim(),
      phone: phone.trim(),
      notes: notes.trim(),
      photoWebp,
      startDate: startIso,
      endDate: endIso,
      membershipHistory: [
        {
          startDate: startIso,
          endDate: endIso,
          months: durationMonths,
          note: 'Member baru',
        },
      ],
      visitHistory: [],
      createdAt: new Date().toISOString(),
    }

    writeStorage(STORAGE_KEYS.MEMBERS, [newMember, ...members])

    const { memberMonthlyPrice } = settingsRepo.getSettings()

    const transaction = posRepo.recordTransaction({
      category: 'Membership',
      customerName: newMember.name,
      memberId: newMember.id,
      paymentMethod,
      qrisProofWebp,
      items: [
        {
          name: `Membership Baru (${durationMonths} Bulan)`,
          qty: durationMonths,
          price: memberMonthlyPrice,
        },
      ],
    })

    return { member: this.getById(newMember.id), transaction }
  },

  renew({
    memberId,
    startDate,
    endDate,
    months = 1,
    paymentMethod,
    qrisProofWebp = null,
  }) {
    ensureSeeded()
    const members = readStorage(STORAGE_KEYS.MEMBERS, [])
    const idx = members.findIndex((m) => m.id === memberId)
    if (idx === -1) throw new Error('Data member tidak ditemukan.')

    const durationMonths = Math.max(1, Number(months) || 1)
    const startIso = startDate ? new Date(startDate).toISOString() : new Date().toISOString()
    const endIso = endDate
      ? new Date(endDate).toISOString()
      : (() => {
          const d = new Date(startIso)
          d.setMonth(d.getMonth() + durationMonths)
          return d.toISOString()
        })()

    const existingHistory = Array.isArray(members[idx].membershipHistory)
      ? members[idx].membershipHistory
      : [{ startDate: members[idx].startDate, endDate: members[idx].endDate, months: 1, note: 'Periode awal' }]

    const updated = {
      ...members[idx],
      startDate: startIso,
      endDate: endIso,
      membershipHistory: [
        ...existingHistory,
        {
          startDate: startIso,
          endDate: endIso,
          months: durationMonths,
          note: 'Perpanjang',
        },
      ],
    }

    const nextList = [...members]
    nextList[idx] = updated
    writeStorage(STORAGE_KEYS.MEMBERS, nextList)

    const { memberMonthlyPrice } = settingsRepo.getSettings()

    const transaction = posRepo.recordTransaction({
      category: 'Membership',
      customerName: updated.name,
      memberId: updated.id,
      paymentMethod,
      qrisProofWebp,
      items: [
        {
          name: `Perpanjang Membership (${durationMonths} Bulan)`,
          qty: durationMonths,
          price: memberMonthlyPrice,
        },
      ],
    })

    return { member: this.getById(updated.id), transaction }
  },

  updatePhoto(memberId, photoWebp) {
    ensureSeeded()
    const members = readStorage(STORAGE_KEYS.MEMBERS, [])
    const next = members.map((m) => (m.id === memberId ? { ...m, photoWebp } : m))
    writeStorage(STORAGE_KEYS.MEMBERS, next)
    return this.getById(memberId)
  },

  recordVisit(codeOrId, { method = 'qr', force = false } = {}) {
    ensureSeeded()
    const extracted = extractMemberCode(codeOrId)
    const normalized = extracted.toLowerCase()
    const members = readStorage(STORAGE_KEYS.MEMBERS, [])
    const idx = members.findIndex(
      (m) => m.id === extracted || m.memberCode.toLowerCase() === normalized
    )
    if (idx === -1) {
      return { status: 'not_found', member: null, visit: null }
    }

    const rawMember = members[idx]
    const currentMember = this.getById(rawMember.id)
    if (currentMember.status === 'expired' && !force) {
      return { status: 'expired', member: currentMember, visit: null }
    }

    const existingVisits = Array.isArray(rawMember.visitHistory)
      ? [...rawMember.visitHistory].sort(
          (a, b) => new Date(b.visitedAt) - new Date(a.visitedAt)
        )
      : []

    const latest = existingVisits[0]
    if (latest && Date.now() - new Date(latest.visitedAt).getTime() < CHECKIN_COOLDOWN_MS) {
      return { status: 'already_checked_in', member: currentMember, visit: latest }
    }

    const newVisit = {
      id: generateId(),
      visitedAt: new Date().toISOString(),
      method,
    }

    const nextList = [...members]
    nextList[idx] = {
      ...rawMember,
      visitHistory: [newVisit, ...existingVisits],
    }
    writeStorage(STORAGE_KEYS.MEMBERS, nextList)

    return {
      status: 'checked_in',
      member: this.getById(rawMember.id),
      visit: newVisit,
    }
  },

  getVisitsInRange(startKey, endKey) {
    return this.getAll()
      .flatMap((member) =>
        (member.visitHistory || [])
          .filter((v) => {
            const key = getLocalDateKey(v.visitedAt)
            return key >= startKey && key <= endKey
          })
          .map((v) => ({
            ...v,
            memberId: member.id,
            memberCode: member.memberCode,
            memberName: member.name,
            memberStatus: member.status,
          }))
      )
      .sort((a, b) => new Date(b.visitedAt) - new Date(a.visitedAt))
  },
}
