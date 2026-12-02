import { uploadWebpToR2 } from '../lib/mediaClient'
import { supabase } from '../lib/supabase'
import { daysRemaining, formatStaffName, getLocalDateKey, getMemberStatus } from '../utils/formatters'
import { posRepo } from './posRepo'
import { settingsRepo } from './settingsRepo'

const DAY_MS = 24 * 60 * 60 * 1000

const MEMBER_SELECT =
  'id, member_code, card_token, name, phone, notes, photo_url, start_date, end_date, membership_history, created_by, created_by_name, created_at, member_visits(id, visited_at, method, recorded_by_name, deleted_at), membership_periods(id, member_id, action_type, months, start_date, end_date, price_per_month, total_amount, payment_method, transaction_id, recorded_by_name, notes, created_at)'

export function canModifyNewMember(member) {
  if (!member?.createdAt) return false
  const createdMs = new Date(member.createdAt).getTime()
  if (Number.isNaN(createdMs)) return false
  return Date.now() - createdMs < DAY_MS
}

function mapPeriodRow(row) {
  return {
    id: row.id,
    memberId: row.member_id,
    actionType: row.action_type || 'new',
    months: Number(row.months) || 1,
    startDate: row.start_date,
    endDate: row.end_date,
    pricePerMonth: Number(row.price_per_month) || 0,
    totalAmount: Number(row.total_amount) || 0,
    paymentMethod: row.payment_method || 'Tunai',
    transactionId: row.transaction_id || null,
    recordedByName: formatStaffName(row.recorded_by_name),
    notes: row.notes || '',
    createdAt: row.created_at,
  }
}

function mapMemberRow(row) {
  const visitHistory = Array.isArray(row.member_visits)
    ? [...row.member_visits]
        .filter((v) => !v.deleted_at)
        .map((v) => ({
          id: v.id,
          visitedAt: v.visited_at,
          method: v.method || 'qr',
          recordedByName: formatStaffName(v.recorded_by_name),
        }))
        .sort((a, b) => new Date(b.visitedAt) - new Date(a.visitedAt))
    : []

  const membershipPeriods = Array.isArray(row.membership_periods)
    ? [...row.membership_periods]
        .map(mapPeriodRow)
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    : []

  return {
    id: row.id,
    memberCode: row.member_code,
    cardToken: row.card_token,
    name: row.name,
    phone: row.phone,
    notes: row.notes || '',
    photoUrl: row.photo_url || null,
    startDate: row.start_date,
    endDate: row.end_date,
    membershipHistory: Array.isArray(row.membership_history) ? row.membership_history : [],
    membershipPeriods,
    visitHistory,
    visitCount: visitHistory.length,
    lastVisitAt: visitHistory[0]?.visitedAt || null,
    status: getMemberStatus(row.end_date),
    createdBy: row.created_by || null,
    createdByName: row.created_by_name || '',
    createdAt: row.created_at,
  }
}

export const memberRepo = {
  canModifyNewMember,

  async getAll() {
    const { data, error } = await supabase
      .from('members')
      .select(MEMBER_SELECT)
      .order('member_code', { ascending: true })

    if (error) throw new Error(error.message || 'Gagal memuat data member.')
    return (data || []).map(mapMemberRow)
  },

  async getById(id) {
    const { data, error } = await supabase
      .from('members')
      .select(MEMBER_SELECT)
      .eq('id', id)
      .maybeSingle()

    if (error) throw new Error(error.message)
    return data ? mapMemberRow(data) : null
  },

  async getPublicCardByToken(cardToken) {
    const clean = String(cardToken || '').trim()
    if (!clean) return null

    const { data, error } = await supabase.rpc('get_public_member_card', {
      p_card_token: clean,
    })

    if (error) throw new Error(error.message || 'Gagal memuat kartu member.')
    if (!data) return null

    return {
      memberCode: data.member_code,
      cardToken: data.card_token,
      name: data.name,
      startDate: data.start_date,
      endDate: data.end_date,
      status: getMemberStatus(data.end_date),
    }
  },

  getExpiringSoonFromList(members = [], maxDays = 7) {
    return members.filter((m) => {
      if (m.status !== 'hampir_habis') return false
      const diff = daysRemaining(m.endDate)
      return diff >= 0 && diff <= maxDays
    })
  },

  async create({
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
    const durationMonths = Math.max(1, Number(months) || 1)
    const startIso = startDate ? new Date(startDate).toISOString() : new Date().toISOString()
    const endIso = endDate
      ? new Date(endDate).toISOString()
      : (() => {
          const d = new Date(startIso)
          d.setMonth(d.getMonth() + durationMonths)
          return d.toISOString()
        })()

    const [photoUrl, qrisProofUrl, settings] = await Promise.all([
      photoWebp ? uploadWebpToR2(photoWebp, 'members') : Promise.resolve(null),
      paymentMethod === 'QRIS' && qrisProofWebp
        ? uploadWebpToR2(qrisProofWebp, 'qris')
        : Promise.resolve(null),
      settingsRepo.getSettings(),
    ])

    const { data: inserted, error } = await supabase
      .from('members')
      .insert({
        member_code: '',
        card_token: '',
        name: name.trim(),
        phone: phone.trim(),
        notes: notes.trim(),
        photo_url: photoUrl,
        start_date: startIso,
        end_date: endIso,
        membership_history: [
          {
            startDate: startIso,
            endDate: endIso,
            months: durationMonths,
            note: 'Member baru',
          },
        ],
      })
      .select(
        'id, member_code, card_token, name, phone, notes, photo_url, start_date, end_date, membership_history, created_by, created_by_name, created_at'
      )
      .single()

    if (error || !inserted) {
      throw new Error(error?.message || 'Gagal menyimpan data member.')
    }

    const transaction = await posRepo.recordTransaction({
      category: 'Membership',
      customerName: inserted.name,
      memberId: inserted.id,
      paymentMethod,
      qrisProofUrl,
      items: [
        {
          name: `Membership Baru (${durationMonths} Bulan)`,
          qty: durationMonths,
          price: settings.memberMonthlyPrice,
        },
      ],
    })

    const { data: periodRow } = await supabase
      .from('membership_periods')
      .insert({
        member_id: inserted.id,
        action_type: 'new',
        months: durationMonths,
        start_date: startIso,
        end_date: endIso,
        price_per_month: settings.memberMonthlyPrice,
        total_amount: transaction.totalAmount,
        payment_method: paymentMethod,
        transaction_id: transaction.id,
        notes: 'Pendaftaran member baru',
      })
      .select(
        'id, member_id, action_type, months, start_date, end_date, price_per_month, total_amount, payment_method, transaction_id, recorded_by_name, notes, created_at'
      )
      .single()

    return {
      member: mapMemberRow({
        ...inserted,
        member_visits: [],
        membership_periods: periodRow ? [periodRow] : [],
      }),
      transaction,
    }
  },

  async renew({
    memberId,
    startDate,
    endDate,
    months = 1,
    paymentMethod,
    qrisProofWebp = null,
    notes = '',
  }) {
    const existing = await this.getById(memberId)
    if (!existing) throw new Error('Data member tidak ditemukan.')

    const durationMonths = Math.max(1, Number(months) || 1)
    const startIso = startDate ? new Date(startDate).toISOString() : new Date().toISOString()
    const endIso = endDate
      ? new Date(endDate).toISOString()
      : (() => {
          const d = new Date(startIso)
          d.setMonth(d.getMonth() + durationMonths)
          return d.toISOString()
        })()

    const nextHistory = [
      ...(existing.membershipHistory || []),
      {
        startDate: startIso,
        endDate: endIso,
        months: durationMonths,
        note: 'Perpanjang',
      },
    ]

    const [qrisProofUrl, settings] = await Promise.all([
      paymentMethod === 'QRIS' && qrisProofWebp
        ? uploadWebpToR2(qrisProofWebp, 'qris')
        : Promise.resolve(null),
      settingsRepo.getSettings(),
    ])

    const { data: updated, error } = await supabase
      .from('members')
      .update({
        start_date: startIso,
        end_date: endIso,
        membership_history: nextHistory,
      })
      .eq('id', memberId)
      .select('id, name')
      .single()

    if (error || !updated) {
      throw new Error(error?.message || 'Gagal memperpanjang membership.')
    }

    const transaction = await posRepo.recordTransaction({
      category: 'Membership',
      customerName: updated.name,
      memberId: updated.id,
      paymentMethod,
      qrisProofUrl,
      items: [
        {
          name: `Perpanjang Membership (${durationMonths} Bulan)`,
          qty: durationMonths,
          price: settings.memberMonthlyPrice,
        },
      ],
    })

    const { error: periodError } = await supabase.from('membership_periods').insert({
      member_id: updated.id,
      action_type: 'renew',
      months: durationMonths,
      start_date: startIso,
      end_date: endIso,
      price_per_month: settings.memberMonthlyPrice,
      total_amount: transaction.totalAmount,
      payment_method: paymentMethod,
      transaction_id: transaction.id,
      notes: String(notes || '').trim() || 'Perpanjang membership',
    })

    if (periodError) {
      throw new Error(periodError.message || 'Gagal menyimpan riwayat periode perpanjangan.')
    }

    const fullMember = await this.getById(updated.id)
    return { member: fullMember, transaction }
  },

  async correctPeriodWithin24h({ memberId, months, startDate, endDate }) {
    const startIso = new Date(startDate).toISOString()
    const endIso = new Date(endDate).toISOString()
    const { error } = await supabase.rpc('correct_new_member_period', {
      p_member_id: memberId,
      p_months: Math.max(1, Number(months) || 1),
      p_start_date: startIso,
      p_end_date: endIso,
    })

    if (error) throw new Error(error.message || 'Gagal mengubah masa aktif member.')
    return await this.getById(memberId)
  },

  async updateDetails(memberId, { name, phone, notes }) {
    const { data, error } = await supabase
      .from('members')
      .update({
        name: String(name || '').trim(),
        phone: String(phone || '').trim(),
        notes: String(notes || '').trim(),
      })
      .eq('id', memberId)
      .select(MEMBER_SELECT)
      .single()

    if (error) throw new Error(error.message || 'Gagal memperbarui profil member.')
    return mapMemberRow(data)
  },

  async deleteMember(memberId) {
    // Clean up initial Membership transaction first while <24h member row still exists for policy verification
    const { error: txErr } = await supabase
      .from('transactions')
      .delete()
      .eq('member_id', memberId)
    if (txErr) throw new Error(txErr.message || 'Gagal menghapus transaksi member baru.')

    const { error } = await supabase.from('members').delete().eq('id', memberId)
    if (error) throw new Error(error.message || 'Gagal menghapus member.')
    return true
  },

  async updatePhoto(memberId, photoWebp) {
    const photoUrl = photoWebp ? await uploadWebpToR2(photoWebp, 'members') : null
    const { data, error } = await supabase
      .from('members')
      .update({ photo_url: photoUrl })
      .eq('id', memberId)
      .select(MEMBER_SELECT)
      .single()

    if (error) throw new Error(error.message || 'Gagal menyimpan foto member.')
    return mapMemberRow(data)
  },

  async recordVisit(tokenOrCode, { method = 'qr', force = false } = {}) {
    const { data, error } = await supabase.rpc('record_member_visit_by_token', {
      p_token_or_code: String(tokenOrCode || '').trim(),
      p_method: method === 'manual' ? 'manual' : 'qr',
      p_force: Boolean(force),
    })

    if (error) throw new Error(error.message || 'Gagal mencatat kunjungan member.')
    if (!data || data.status === 'not_found') {
      return { status: 'not_found', member: null, visit: null, totalVisits: 0 }
    }

    const normalizedStatus = data.status === 'checked_in' ? 'recorded' : data.status

    return {
      status: normalizedStatus,
      memberStatus: data.member_status || data.member?.status,
      totalVisits: Number(data.total_visits || 0),
      member: data.member
        ? {
            id: data.member.id,
            memberCode: data.member.member_code,
            cardToken: data.member.card_token,
            name: data.member.name,
            phone: data.member.phone,
            photoUrl: data.member.photo_url || null,
            startDate: data.member.start_date,
            endDate: data.member.end_date,
            status: data.member.status,
            visitCount: Number(data.total_visits || 0),
          }
        : null,
      visit: data.visit
        ? {
            id: data.visit.id,
            visitedAt: data.visit.visited_at,
            method: data.visit.method,
            recordedByName: data.visit.recorded_by_name || '',
          }
        : null,
    }
  },

  getVisitsInRangeFromList(members = [], startKey, endKey) {
    return members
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
