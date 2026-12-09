import { uploadPaymentProofs, uploadWebpToR2 } from '../lib/mediaClient'
import { fetchAllRows, supabase } from '../lib/supabase'
import {
  formatStaffName,
  getLocalDateKey,
  getMemberStatus,
} from '../utils/formatters'
import { mapTransaction } from './posRepo'

const DAY_MS = 24 * 60 * 60 * 1000

const MEMBER_SELECT =
  'id, member_code, card_token, name, phone, notes, photo_url, start_date, end_date, is_free, custom_registration, membership_history, created_by, created_by_name, created_at, member_visits(id, visited_at, method, recorded_by_name, deleted_at), membership_periods(id, member_id, action_type, months, start_date, end_date, price_per_month, discount_amount, total_amount, payment_method, transaction_id, recorded_by_name, notes, created_at)'

export function canModifyNewMember(member) {
  if (!member?.createdAt) return false
  const createdMs = new Date(member.createdAt).getTime()
  if (Number.isNaN(createdMs)) return false
  const diff = Date.now() - createdMs
  return diff >= -5 * 60 * 1000 && diff < DAY_MS
}

export function canDeleteNewMember(member) {
  if (!member?.createdAt) return false
  const createdMs = new Date(member.createdAt).getTime()
  if (Number.isNaN(createdMs)) return false
  const diff = Date.now() - createdMs
  return diff >= -5 * 60 * 1000 && diff < 5 * DAY_MS
}

export function canDeleteMembershipPeriod(period) {
  if (!period || period.actionType !== 'renew') return false
  const refTime = period.createdAt || period.startDate
  if (!refTime) return false
  const createdMs = new Date(refTime).getTime()
  if (Number.isNaN(createdMs)) return false
  const diff = Date.now() - createdMs
  return diff >= -5 * 60 * 1000 && diff < 5 * DAY_MS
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
    discountAmount: Number(row.discount_amount) || 0,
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
    isFree: Boolean(row.is_free),
    customRegistration: row.custom_registration,
    status: getMemberStatus(row.end_date, row.membership_history?.[0]?.startDate || row.start_date),
    createdBy: row.created_by || null,
    createdByName: row.created_by_name || '',
    createdAt: row.created_at,
  }
}

export const memberRepo = {
  canModifyNewMember,

  async getAll() {
    const { data, error } = await fetchAllRows((from, to) =>
      supabase
        .from('members')
        .select(MEMBER_SELECT)
        .order('member_code', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to)
    )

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
      status: getMemberStatus(data.end_date, data.first_start || data.start_date),
    }
  },

  async importLegacy({ name, phone, notes = '', startDate, endDate }) {
    const { data, error } = await supabase.rpc('import_legacy_member', {
      p_name: String(name || '').trim(),
      p_phone: String(phone || '').trim(),
      p_notes: String(notes || '').trim(),
      p_start_date: startDate ? new Date(`${startDate}T00:00:00+07:00`).toISOString() : null,
      p_end_date: endDate ? new Date(`${endDate}T23:59:59+07:00`).toISOString() : null,
    })
    if (error || !data) {
      throw new Error(error?.message || 'Gagal menambahkan member lama.')
    }
    return mapMemberRow(data)
  },

  async createFree({ memberId, name, phone, notes, photoWebp, startDate, endDate }) {
    const photoUrl = photoWebp ? await uploadWebpToR2(photoWebp, 'members') : null
    const { error } = await supabase.rpc('create_free_member', {
      p_id: memberId,
      p_name: name,
      p_phone: phone,
      p_notes: notes,
      p_photo_url: photoUrl,
      p_start_date: startDate,
      p_end_date: endDate,
    })
    if (error) throw new Error(error.message || 'Gagal menambahkan member Free.')
  },

  async create({
    name,
    phone,
    notes = '',
    photoWebp = null,
    startDate,
    endDate = null,
    requestId,
    months = 1,
    paymentMethod,
    qrisProofWebp = null,
    discountAmount = 0,
  }) {
    const durationMonths = Math.max(1, Math.round(Number(months) || 1))
    const startIso = startDate ? new Date(startDate).toISOString() : new Date().toISOString()

    const [photoUrl, qrisProofUrl] = await Promise.all([
      photoWebp ? uploadWebpToR2(photoWebp, 'members') : Promise.resolve(null),
      ['QRIS', 'Transfer'].includes(paymentMethod)
        ? uploadPaymentProofs(qrisProofWebp)
        : Promise.resolve(null),
    ])

    const { data, error } = await supabase.rpc('create_member_atomic', {
      p_name: name.trim(),
      p_phone: phone.trim(),
      p_notes: notes.trim(),
      p_photo_url: photoUrl,
      p_start_date: startIso,
      p_request_id: requestId,
      ...(endDate ? { p_custom_end_date: endDate } : { p_months: durationMonths }),
      p_payment_method: paymentMethod,
      p_qris_proof_url: qrisProofUrl,
      p_discount: Math.max(0, Math.round(Number(discountAmount) || 0)),
    })

    if (error || !data?.member || !data?.transaction) {
      throw new Error(error?.message || 'Gagal menyimpan data member.')
    }

    return {
      member: mapMemberRow({
        ...data.member,
        member_visits: [],
        membership_periods: data.period ? [data.period] : [],
      }),
      transaction: mapTransaction(data.transaction),
    }
  },

  async renew({
    memberId,
    startDate,
    requestId,
    months = 1,
    paymentMethod,
    qrisProofWebp = null,
    notes = '',
    discountAmount = 0,
  }) {
    const durationMonths = Math.max(1, Math.round(Number(months) || 1))
    const startIso = startDate ? new Date(startDate).toISOString() : new Date().toISOString()

    const qrisProofUrl = ['QRIS', 'Transfer'].includes(paymentMethod)
      ? await uploadPaymentProofs(qrisProofWebp)
      : null

    const { data, error } = await supabase.rpc('renew_member_atomic', {
      p_member_id: memberId,
      p_start_date: startIso,
      p_request_id: requestId,
      p_months: durationMonths,
      p_payment_method: paymentMethod,
      p_qris_proof_url: qrisProofUrl,
      p_notes: String(notes || '').trim(),
      p_discount: Math.max(0, Math.round(Number(discountAmount) || 0)),
    })

    if (error || !data?.transaction) {
      throw new Error(error?.message || 'Gagal memperpanjang membership.')
    }

    return { member: mapMemberRow(data.member), transaction: mapTransaction(data.transaction) }
  },

  async updateAccessPeriod({ memberId, isFree, months, startDate, endDate }) {
    const dates = {
      p_start_date: new Date(startDate).toISOString(),
      p_end_date: new Date(endDate).toISOString(),
    }
    const { error } = isFree
      ? await supabase.rpc('update_free_member_access', { p_id: memberId, ...dates })
      : await supabase.rpc('correct_new_member_period', {
          p_member_id: memberId,
          p_months: Math.max(1, Number(months) || 1),
          ...dates,
        })

    if (error) throw new Error(error.message || 'Gagal mengubah masa aktif member.')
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

  async updatePhone(memberId, phone) {
    const { data, error } = await supabase.rpc('update_member_phone', {
      p_member_id: memberId,
      p_phone: String(phone || '').trim(),
    })
    if (error || !data) {
      throw new Error(error?.message || 'Gagal memperbarui nomor HP member.')
    }
    return mapMemberRow(data)
  },

  async deleteMember(memberId) {
    const { error } = await supabase.rpc('delete_new_member_atomic', { p_member_id: memberId })
    if (error) throw new Error(error.message || 'Gagal menghapus member.')
    return true
  },

  async deleteMembershipPeriod({ memberId, periodId = null, historyIndex = null }) {
    const { error } = await supabase.rpc('delete_membership_period_atomic', {
      p_member_id: memberId,
      p_period_id: periodId,
      p_history_index: historyIndex,
    })
    if (error) throw new Error(error.message || 'Gagal menghapus perpanjangan member.')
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
