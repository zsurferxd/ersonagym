import { getMemberStatus } from '../utils/formatters'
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

export const memberRepo = {
  getAll() {
    ensureSeeded()
    const members = readStorage(STORAGE_KEYS.MEMBERS, [])
    return members
      .map((member) => ({
        ...member,
        membershipHistory: Array.isArray(member.membershipHistory)
          ? member.membershipHistory
          : [{ startDate: member.startDate, endDate: member.endDate, months: 1, note: 'Aktif' }],
        status: getMemberStatus(member.endDate),
      }))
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
}
