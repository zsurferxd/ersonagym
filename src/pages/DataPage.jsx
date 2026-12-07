import { useMemo, useState } from 'react'
import { DeleteOrRequestModal } from '../components/DeleteOrRequestModal'
import { MemberDetailModal } from '../components/MemberDetailModal'
import { hasStaffPermission } from '../repositories/authRepo'
import { memberRepo } from '../repositories/memberRepo'
import { getTrashDaysUntilPurge, trashRepo } from '../repositories/trashRepo'
import {
  formatDate,
  formatDateTime,
  formatRupiah,
  getLocalDateKey,
} from '../utils/formatters'

function groupByKey(items, getGroupInfo) {
  const map = new Map()
  items.forEach((item) => {
    const info = getGroupInfo(item)
    const key = info.key || 'lainnya'
    if (!map.has(key)) {
      map.set(key, {
        key,
        label: info.label || 'Lainnya',
        sortVal: info.sortVal ?? info.label ?? '',
        items: [],
      })
    }
    map.get(key).items.push(item)
  })
  return Array.from(map.values())
}

function summarizeItemsText(items = []) {
  if (!Array.isArray(items) || items.length === 0) return '-'
  return items.map((i) => `${i.name} x${i.qty}`).join(', ')
}

export function DataPage({
  lang = 'id',
  profile,
  members = [],
  visits = [],
  transactions = [],
  ledgerEntries = [],
  closedShifts = [],
  deletionRequests = [],
  trashItems = { visits: [], transactions: [], memberVisits: [], ledgerEntries: [], shifts: [], items: [] },
  onRefresh,
  onOpenSavedReceipt,
  onRequestRenew,
}) {
  const [subTab, setSubTab] = useState('harian')
  const [search, setSearch] = useState('')

  const [visitGroupBy, setVisitGroupBy] = useState('date')
  const [memberGroupBy, setMemberGroupBy] = useState('status')
  const [txGroupBy, setTxGroupBy] = useState('date')
  const [checkinGroupBy, setCheckinGroupBy] = useState('date')
  const [trashFilter, setTrashFilter] = useState('all')

  const [selectedMemberId, setSelectedMemberId] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [reviewNotes, setReviewNotes] = useState({})
  const [busyId, setBusyId] = useState('')
  const [feedback, setFeedback] = useState({ type: '', text: '' })

  const canEditMembers = hasStaffPermission(profile, 'edit_members')
  const pendingRequests = useMemo(
    () => deletionRequests.filter((r) => r.status === 'pending'),
    [deletionRequests]
  )
  const processedRequests = useMemo(
    () => deletionRequests.filter((r) => r.status !== 'pending'),
    [deletionRequests]
  )

  const selectedMember = useMemo(
    () => members.find((m) => m.id === selectedMemberId) || null,
    [members, selectedMemberId]
  )

  // Summary metrics
  const overviewStats = useMemo(() => {
    const totalVisitPeople = visits.reduce((s, v) => s + (v.qty || 1), 0)
    const totalVisitRevenue = visits.reduce((s, v) => s + (v.totalAmount || 0), 0)
    const activeMembers = members.filter((m) => m.status === 'aktif').length
    const expiringMembers = members.filter((m) => m.status === 'hampir_habis').length
    const expiredMembers = members.filter((m) => m.status === 'expired').length
    const totalSalesRevenue = transactions.reduce((s, tx) => s + (tx.totalAmount || 0), 0)
    return {
      totalVisitPeople,
      totalVisitRevenue,
      activeMembers,
      expiringMembers,
      expiredMembers,
      totalSalesRevenue,
    }
  }, [visits, members, transactions])

  // Daily visits filtered & grouped
  const filteredVisits = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return visits
    return visits.filter(
      (v) =>
        (v.visitorName || '').toLowerCase().includes(q) ||
        (v.paymentMethod || '').toLowerCase().includes(q) ||
        (v.recordedByName || '').toLowerCase().includes(q)
    )
  }, [visits, search])

  const groupedVisits = useMemo(() => {
    if (visitGroupBy === 'none') {
      return [{ key: 'all', label: 'Semua Pengunjung Harian', items: filteredVisits }]
    }
    if (visitGroupBy === 'payment') {
      return groupByKey(filteredVisits, (v) => ({
        key: v.paymentMethod,
        label: `Metode: ${v.paymentMethod}`,
      }))
    }
    if (visitGroupBy === 'staff') {
      return groupByKey(filteredVisits, (v) => ({
        key: v.recordedByName || 'Staf Costa Gym',
        label: `Pencatat: ${v.recordedByName || 'Staf Costa Gym'}`,
      }))
    }
    return groupByKey(filteredVisits, (v) => {
      const k = getLocalDateKey(v.visitedAt)
      return { key: k, label: formatDate(v.visitedAt) }
    })
  }, [filteredVisits, visitGroupBy])

  // Members filtered & grouped
  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return members
    return members.filter(
      (m) =>
        (m.name || '').toLowerCase().includes(q) ||
        (m.memberCode || '').toLowerCase().includes(q) ||
        (m.phone || '').toLowerCase().includes(q) ||
        (m.createdByName || '').toLowerCase().includes(q)
    )
  }, [members, search])

  const groupedMembers = useMemo(() => {
    if (memberGroupBy === 'none') {
      return [{ key: 'all', label: 'Semua Member', items: filteredMembers }]
    }
    if (memberGroupBy === 'staff') {
      return groupByKey(filteredMembers, (m) => ({
        key: m.createdByName || 'Staf Costa Gym',
        label: `Didaftarkan oleh: ${m.createdByName || 'Staf Costa Gym'}`,
      }))
    }
    const statusLabels = {
      aktif: 'Status: Aktif',
      hampir_habis: 'Status: Hampir Habis (<= 7 Hari)',
      belum_aktif: 'Status: Belum Aktif',
      expired: 'Status: Expired',
    }
    return groupByKey(filteredMembers, (m) => ({
      key: m.status,
      label: statusLabels[m.status] || m.status,
    }))
  }, [filteredMembers, memberGroupBy])

  // Transactions filtered & grouped
  const filteredTransactions = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return transactions
    return transactions.filter(
      (tx) =>
        (tx.receiptNo || '').toLowerCase().includes(q) ||
        (tx.customerName || '').toLowerCase().includes(q) ||
        (tx.category || '').toLowerCase().includes(q) ||
        (tx.recordedByName || '').toLowerCase().includes(q) ||
        summarizeItemsText(tx.items).toLowerCase().includes(q)
    )
  }, [transactions, search])

  const groupedTransactions = useMemo(() => {
    if (txGroupBy === 'none') {
      return [{ key: 'all', label: 'Semua Transaksi Penjualan', items: filteredTransactions }]
    }
    if (txGroupBy === 'category') {
      return groupByKey(filteredTransactions, (tx) => ({
        key: tx.category,
        label: `Kategori: ${tx.category}`,
      }))
    }
    if (txGroupBy === 'payment') {
      return groupByKey(filteredTransactions, (tx) => ({
        key: tx.paymentMethod,
        label: `Metode: ${tx.paymentMethod}`,
      }))
    }
    if (txGroupBy === 'staff') {
      return groupByKey(filteredTransactions, (tx) => ({
        key: tx.recordedByName || 'Staf Costa Gym',
        label: `Pencatat: ${tx.recordedByName || 'Staf Costa Gym'}`,
      }))
    }
    return groupByKey(filteredTransactions, (tx) => {
      const k = getLocalDateKey(tx.createdAt)
      return { key: k, label: formatDate(tx.createdAt) }
    })
  }, [filteredTransactions, txGroupBy])

  // Member check-in history & Staff productivity breakdown for Operasional tab
  const allMemberCheckIns = useMemo(() => {
    const list = members.flatMap((m) =>
      (m.visitHistory || []).map((v) => ({
        id: v.id,
        memberId: m.id,
        memberCode: m.memberCode,
        memberName: m.name,
        visitedAt: v.visitedAt,
        method: v.method || 'qr',
        recordedByName: v.recordedByName || 'Staf Costa Gym',
      }))
    )
    const q = search.trim().toLowerCase()
    return list
      .filter((item) => {
        if (!q) return true
        return (
          item.memberName.toLowerCase().includes(q) ||
          item.memberCode.toLowerCase().includes(q) ||
          item.recordedByName.toLowerCase().includes(q)
        )
      })
      .sort((a, b) => new Date(b.visitedAt) - new Date(a.visitedAt))
  }, [members, search])

  const groupedCheckIns = useMemo(() => {
    if (checkinGroupBy === 'none') {
      return [{ key: 'all', label: 'Semua Log Check-In Member', items: allMemberCheckIns }]
    }
    if (checkinGroupBy === 'method') {
      return groupByKey(allMemberCheckIns, (c) => ({
        key: c.method,
        label: `Metode: ${c.method.toUpperCase()}`,
      }))
    }
    if (checkinGroupBy === 'staff') {
      return groupByKey(allMemberCheckIns, (c) => ({
        key: c.recordedByName,
        label: `Dicatat oleh: ${c.recordedByName}`,
      }))
    }
    return groupByKey(allMemberCheckIns, (c) => ({
      key: getLocalDateKey(c.visitedAt),
      label: formatDate(c.visitedAt),
    }))
  }, [allMemberCheckIns, checkinGroupBy])

  const staffAuditSummary = useMemo(() => {
    const map = new Map()
    const ensure = (name) => {
      const key = name || 'Staf Costa Gym'
      if (!map.has(key)) {
        map.set(key, {
          name: key,
          txCount: 0,
          txAmount: 0,
          visitCount: 0,
          memberRegistrations: 0,
          checkIns: 0,
        })
      }
      return map.get(key)
    }

    transactions.forEach((tx) => {
      const row = ensure(tx.recordedByName)
      row.txCount += 1
      row.txAmount += tx.totalAmount || 0
    })
    visits.forEach((v) => {
      const row = ensure(v.recordedByName)
      row.visitCount += v.qty || 1
    })
    members.forEach((m) => {
      const row = ensure(m.createdByName)
      row.memberRegistrations += 1
      ;(m.visitHistory || []).forEach((cv) => {
        ensure(cv.recordedByName).checkIns += 1
      })
    })
    return Array.from(map.values()).sort((a, b) => b.txAmount - a.txAmount)
  }, [transactions, visits, members])

  const visibleTrashItems = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (trashItems.items || []).filter((item) => {
      if (trashFilter !== 'all' && item.targetType !== trashFilter) return false
      if (!q) return true
      return (
        (item.title || '').toLowerCase().includes(q) ||
        (item.deleteReason || '').toLowerCase().includes(q) ||
        (item.deletedByName || '').toLowerCase().includes(q) ||
        (item.recordedByName || '').toLowerCase().includes(q)
      )
    })
  }, [trashItems, trashFilter, search])

  const handleReviewRequest = async (reqId, decision) => {
    setBusyId(reqId)
    setFeedback({ type: '', text: '' })
    try {
      await trashRepo.reviewRequest({
        requestId: reqId,
        decision,
        reviewNotes: reviewNotes[reqId] || '',
      })
      setFeedback({
        type: 'success',
        text:
          decision === 'approved'
            ? 'Permintaan disetujui. Data dipindahkan ke Tong Sampah.'
            : 'Permintaan hapus ditolak. Data tetap dipertahankan.',
      })
      await onRefresh()
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Gagal memproses permintaan.' })
    } finally {
      setBusyId('')
    }
  }

  const handleRestoreTrash = async (item) => {
    setBusyId(`${item.targetType}-${item.id}`)
    setFeedback({ type: '', text: '' })
    try {
      await trashRepo.restoreItem({
        targetType: item.targetType,
        targetId: item.id,
      })
      setFeedback({
        type: 'success',
        text: `Data "${item.title}" berhasil dipulihkan dan masuk kembali ke laporan aktif.`,
      })
      await onRefresh()
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Gagal memulihkan data.' })
    } finally {
      setBusyId('')
    }
  }

  const subTabs = [
    { id: 'harian', label: `Pengunjung Harian (${visits.length})` },
    { id: 'member', label: `Member (${members.length})` },
    { id: 'penjualan', label: `Penjualan (${transactions.length})` },
    { id: 'operasional', label: 'Check-In, Shift & Kas' },
    {
      id: 'sampah',
      label: `Permintaan & Tong Sampah (${trashItems.items?.length || 0})`,
      badge: pendingRequests.length,
    },
  ]

  return (
    <div className="space-y-6">
      {/* Top Owner Data Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-lg border border-border-subtle bg-surface p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            Total Pengunjung Harian
          </p>
          <p className="mt-1.5 font-mono text-2xl font-extrabold text-abyssal tabular-nums">
            {overviewStats.totalVisitPeople} org
          </p>
          <p className="mt-1 font-mono text-xs text-ink-muted tabular-nums">
            {visits.length} catatan · {formatRupiah(overviewStats.totalVisitRevenue)}
          </p>
        </div>

        <div className="rounded-lg border border-border-subtle bg-surface p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            Ringkasan Member
          </p>
          <p className="mt-1.5 font-mono text-2xl font-extrabold text-abyssal tabular-nums">
            {members.length} member
          </p>
          <p className="mt-1 text-xs text-ink-muted tabular-nums">
            {overviewStats.activeMembers} aktif · {overviewStats.expiringMembers} hampir habis ·{' '}
            {overviewStats.expiredMembers} expired
          </p>
        </div>

        <div className="rounded-lg border border-border-subtle bg-surface p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            Total Penjualan Tercatat
          </p>
          <p className="mt-1.5 font-mono text-2xl font-extrabold text-abyssal tabular-nums">
            {formatRupiah(overviewStats.totalSalesRevenue)}
          </p>
          <p className="mt-1 font-mono text-xs text-ink-muted tabular-nums">
            {transactions.length} struk transaksi aktif
          </p>
        </div>

        <div className="rounded-lg border border-border-subtle bg-surface p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            Antrean Hapus &amp; Tong Sampah
          </p>
          <p className="mt-1.5 font-mono text-2xl font-extrabold text-abyssal tabular-nums">
            {pendingRequests.length} pending
          </p>
          <p className="mt-1 font-mono text-xs text-ink-muted tabular-nums">
            {trashItems.items?.length || 0} item di Tong Sampah (retensi 3 bln)
          </p>
        </div>
      </div>

      {/* Sub-tabs & Search Toolbar */}
      <div className="rounded-lg border border-border-subtle bg-surface p-3 space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {subTabs.map((tab) => {
            const active = subTab === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`min-h-[38px] rounded-md px-3.5 text-xs font-semibold transition-colors flex items-center gap-2 ${
                  active
                    ? 'bg-brand-primary text-white'
                    : 'bg-canvas text-ink-muted hover:text-abyssal hover:bg-surface-muted'
                }`}
              >
                <span>{tab.label}</span>
                {tab.badge > 0 ? (
                  <span className="rounded-full bg-amber-400 px-1.5 py-0.5 font-mono text-[10px] font-bold text-abyssal">
                    {tab.badge}
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-3">
          <input
            type="search"
            aria-label="Cari data"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama, kode, nomor struk, kategori, atau nama staf pencatat..."
            className="w-full sm:w-96 min-h-[38px] rounded-md border border-border-subtle bg-canvas px-3 text-xs sm:text-sm text-abyssal"
          />

          {subTab === 'harian' ? (
            <label className="flex items-center gap-2 text-xs font-semibold text-abyssal">
              <span>Kelompokkan:</span>
              <select
                value={visitGroupBy}
                onChange={(e) => setVisitGroupBy(e.target.value)}
                className="min-h-[36px] rounded border border-border-subtle bg-canvas px-2.5 text-xs font-semibold text-abyssal"
              >
                <option value="date">Per Tanggal</option>
                <option value="payment">Per Metode Bayar</option>
                <option value="staff">Per Staf Pencatat</option>
                <option value="none">Tidak Dikelompokkan</option>
              </select>
            </label>
          ) : subTab === 'member' ? (
            <label className="flex items-center gap-2 text-xs font-semibold text-abyssal">
              <span>Kelompokkan:</span>
              <select
                value={memberGroupBy}
                onChange={(e) => setMemberGroupBy(e.target.value)}
                className="min-h-[36px] rounded border border-border-subtle bg-canvas px-2.5 text-xs font-semibold text-abyssal"
              >
                <option value="status">Per Status</option>
                <option value="staff">Per Staf Pendaftar</option>
                <option value="none">Tidak Dikelompokkan</option>
              </select>
            </label>
          ) : subTab === 'penjualan' ? (
            <label className="flex items-center gap-2 text-xs font-semibold text-abyssal">
              <span>Kelompokkan:</span>
              <select
                value={txGroupBy}
                onChange={(e) => setTxGroupBy(e.target.value)}
                className="min-h-[36px] rounded border border-border-subtle bg-canvas px-2.5 text-xs font-semibold text-abyssal"
              >
                <option value="date">Per Tanggal</option>
                <option value="category">Per Kategori</option>
                <option value="payment">Per Metode Bayar</option>
                <option value="staff">Per Staf Pencatat</option>
                <option value="none">Tidak Dikelompokkan</option>
              </select>
            </label>
          ) : subTab === 'operasional' ? (
            <label className="flex items-center gap-2 text-xs font-semibold text-abyssal">
              <span>Kelompokkan Check-In:</span>
              <select
                value={checkinGroupBy}
                onChange={(e) => setCheckinGroupBy(e.target.value)}
                className="min-h-[36px] rounded border border-border-subtle bg-canvas px-2.5 text-xs font-semibold text-abyssal"
              >
                <option value="date">Per Tanggal</option>
                <option value="method">Per Metode (QR / Manual)</option>
                <option value="staff">Per Staf Pencatat</option>
                <option value="none">Tidak Dikelompokkan</option>
              </select>
            </label>
          ) : (
            <label className="flex items-center gap-2 text-xs font-semibold text-abyssal">
              <span>Filter Tong Sampah:</span>
              <select
                value={trashFilter}
                onChange={(e) => setTrashFilter(e.target.value)}
                className="h-[38px] rounded border border-border-subtle bg-canvas px-2.5 text-xs font-semibold text-abyssal"
              >
                <option value="all">Semua Tipe</option>
                <option value="visit">Pengunjung Harian</option>
                <option value="transaction">Transaksi / Belanjaan</option>
                <option value="member_visit">Check-In Member</option>
                <option value="ledger_entry">Catatan Kas Manual</option>
                <option value="shift">Catatan Shift</option>
              </select>
            </label>
          )}
        </div>
      </div>

      {feedback.text ? (
        <div
          role="status"
          className={`rounded-md border px-4 py-3 text-xs font-semibold ${
            feedback.type === 'error'
              ? 'border-red-200 bg-red-50 text-signal-danger'
              : 'border-emerald-200 bg-[#F0FDF4] text-signal-success'
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      {/* SUB-TAB 1: PENGUNJUNG HARIAN (FULL SCROLLABLE) */}
      {subTab === 'harian' ? (
        <div className="space-y-4">
          {groupedVisits.length === 0 || filteredVisits.length === 0 ? (
            <div className="rounded-lg border border-border-subtle bg-surface p-8 text-center text-sm text-ink-muted">
              Tidak ada data pengunjung harian yang cocok.
            </div>
          ) : (
            groupedVisits.map((group) => {
              const subtotalPeople = group.items.reduce((s, v) => s + (v.qty || 1), 0)
              const subtotalAmount = group.items.reduce((s, v) => s + (v.totalAmount || 0), 0)
              return (
                <section
                  key={group.key}
                  className="rounded-lg border border-border-subtle bg-surface overflow-hidden"
                >
                  <header className="flex flex-wrap items-center justify-between gap-2 bg-canvas border-b border-border-subtle px-5 py-3">
                    <h2 className="text-sm font-bold text-abyssal">{group.label}</h2>
                    <div className="flex items-center gap-3 font-mono text-xs font-semibold text-abyssal tabular-nums">
                      <span>{subtotalPeople} org ({group.items.length} catatan)</span>
                      <span className="text-brand-primary-hover">{formatRupiah(subtotalAmount)}</span>
                    </div>
                  </header>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-border-subtle bg-surface text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                          <th className="py-2.5 px-4">Waktu</th>
                          <th className="py-2.5 px-4">Nama Pengunjung</th>
                          <th className="py-2.5 px-4">Jumlah</th>
                          <th className="py-2.5 px-4">Total</th>
                          <th className="py-2.5 px-4">Metode</th>
                          <th className="py-2.5 px-4">Dicatat Oleh</th>
                          <th className="py-2.5 px-4 text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-subtle text-xs">
                        {group.items.map((v) => (
                          <tr key={v.id} className="hover:bg-canvas/60">
                            <td className="py-2.5 px-4 font-mono text-ink-muted whitespace-nowrap">
                              {formatDateTime(v.visitedAt)}
                            </td>
                            <td className="py-2.5 px-4 font-semibold text-abyssal">
                              {v.visitorName}
                            </td>
                            <td className="py-2.5 px-4 font-mono text-abyssal">{v.qty}</td>
                            <td className="py-2.5 px-4 font-mono font-bold text-abyssal whitespace-nowrap">
                              {formatRupiah(v.totalAmount)}
                            </td>
                            <td className="py-2.5 px-4">
                              <span className="rounded border border-border-subtle bg-canvas px-2 py-0.5 font-semibold text-abyssal">
                                {v.paymentMethod}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-ink-muted">
                              {v.recordedByName || 'Staf Costa Gym'}
                            </td>
                            <td className="py-2.5 px-4 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() =>
                                  setDeleteTarget({
                                    targetType: 'visit',
                                    targetId: v.id,
                                    summary: `Pengunjung Harian: ${v.visitorName} (${v.qty}x · ${formatDateTime(v.visitedAt)})`,
                                    amount: v.totalAmount,
                                    recordedByName: v.recordedByName,
                                    occurredAt: v.visitedAt,
                                  })
                                }
                                className="min-h-[28px] rounded border border-red-200 bg-surface px-2.5 text-[11px] font-semibold text-signal-danger hover:bg-red-50"
                              >
                                Hapus
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )
            })
          )}
        </div>
      ) : subTab === 'member' ? (
        /* SUB-TAB 2: MEMBER (FULL SCROLLABLE) */
        <div className="space-y-4">
          {groupedMembers.length === 0 || filteredMembers.length === 0 ? (
            <div className="rounded-lg border border-border-subtle bg-surface p-8 text-center text-sm text-ink-muted">
              Tidak ada data member yang cocok.
            </div>
          ) : (
            groupedMembers.map((group) => (
              <section
                key={group.key}
                className="rounded-lg border border-border-subtle bg-surface overflow-hidden"
              >
                <header className="flex flex-wrap items-center justify-between gap-2 bg-canvas border-b border-border-subtle px-5 py-3">
                  <h2 className="text-sm font-bold text-abyssal">{group.label}</h2>
                  <span className="font-mono text-xs font-semibold text-ink-muted">
                    {group.items.length} member
                  </span>
                </header>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-border-subtle bg-surface text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                        <th className="py-2.5 px-4">Kode</th>
                        <th className="py-2.5 px-4">Nama &amp; HP</th>
                        <th className="py-2.5 px-4">Masa Aktif</th>
                        <th className="py-2.5 px-4">Periode</th>
                        <th className="py-2.5 px-4">Kunjungan</th>
                        <th className="py-2.5 px-4">Didaftarkan Oleh</th>
                        <th className="py-2.5 px-4 text-right">Detail</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle text-xs">
                      {group.items.map((m) => (
                        <tr key={m.id} className="hover:bg-canvas/60">
                          <td className="py-2.5 px-4 font-mono font-bold text-abyssal whitespace-nowrap">
                            {m.memberCode}
                          </td>
                          <td className="py-2.5 px-4">
                            <p className="font-bold text-abyssal">{m.name}</p>
                            <p className="font-mono text-[11px] text-ink-muted">{m.phone}</p>
                          </td>
                          <td className="py-2.5 px-4 font-mono text-ink-muted whitespace-nowrap">
                            {formatDate(m.startDate)} - {formatDate(m.endDate)}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-abyssal">
                            {(m.membershipPeriods || []).length ||
                              (m.membershipHistory || []).length ||
                              1}
                            x transaksi
                          </td>
                          <td className="py-2.5 px-4 font-mono text-abyssal">
                            {m.visitCount || 0}x
                          </td>
                          <td className="py-2.5 px-4 text-ink-muted">
                            {m.createdByName || 'Staf Costa Gym'}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setSelectedMemberId(m.id)}
                              className="min-h-[28px] rounded border border-border-subtle bg-surface px-2.5 text-[11px] font-semibold text-abyssal hover:bg-surface-muted"
                            >
                              Detail
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))
          )}
        </div>
      ) : subTab === 'penjualan' ? (
        /* SUB-TAB 3: PENJUALAN (FULL SCROLLABLE) */
        <div className="space-y-4">
          {groupedTransactions.length === 0 || filteredTransactions.length === 0 ? (
            <div className="rounded-lg border border-border-subtle bg-surface p-8 text-center text-sm text-ink-muted">
              Tidak ada data penjualan yang cocok.
            </div>
          ) : (
            groupedTransactions.map((group) => {
              const subtotalAmount = group.items.reduce((s, tx) => s + (tx.totalAmount || 0), 0)
              return (
                <section
                  key={group.key}
                  className="rounded-lg border border-border-subtle bg-surface overflow-hidden"
                >
                  <header className="flex flex-wrap items-center justify-between gap-2 bg-canvas border-b border-border-subtle px-5 py-3">
                    <h2 className="text-sm font-bold text-abyssal">{group.label}</h2>
                    <div className="flex items-center gap-3 font-mono text-xs font-semibold tabular-nums">
                      <span className="text-ink-muted">{group.items.length} transaksi</span>
                      <span className="text-brand-primary-hover">{formatRupiah(subtotalAmount)}</span>
                    </div>
                  </header>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-border-subtle bg-surface text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                          <th className="py-2.5 px-4">No. Struk</th>
                          <th className="py-2.5 px-4">Waktu</th>
                          <th className="py-2.5 px-4">Pelanggan &amp; Rincian</th>
                          <th className="py-2.5 px-4">Kategori</th>
                          <th className="py-2.5 px-4">Metode</th>
                          <th className="py-2.5 px-4">Dicatat Oleh</th>
                          <th className="py-2.5 px-4 text-right">Total</th>
                          <th className="py-2.5 px-4 text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-subtle text-xs">
                        {group.items.map((tx) => (
                          <tr key={tx.id} className="hover:bg-canvas/60">
                            <td className="py-2.5 px-4 font-mono font-semibold text-abyssal whitespace-nowrap">
                              {tx.receiptNo}
                            </td>
                            <td className="py-2.5 px-4 font-mono text-ink-muted whitespace-nowrap">
                              {formatDateTime(tx.createdAt)}
                            </td>
                            <td className="py-2.5 px-4">
                              <p className="font-bold text-abyssal">{tx.customerName}</p>
                              <p className="text-[11px] text-ink-muted">
                                {summarizeItemsText(tx.items)}
                              </p>
                            </td>
                            <td className="py-2.5 px-4">
                              {tx.category}
                            </td>
                            <td className="py-2.5 px-4">
                              <span className="rounded border border-border-subtle bg-canvas px-2 py-0.5 font-semibold text-abyssal">
                                {tx.paymentMethod}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-ink-muted">
                              {tx.recordedByName || 'Staf Costa Gym'}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono font-bold text-abyssal whitespace-nowrap">
                              {formatRupiah(tx.totalAmount)}
                            </td>
                            <td className="py-2.5 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => onOpenSavedReceipt(tx)}
                                  className="min-h-[28px] rounded border border-border-subtle bg-surface px-2 text-[11px] font-semibold text-abyssal hover:bg-surface-muted"
                                >
                                  Struk
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDeleteTarget({
                                      targetType: 'transaction',
                                      targetId: tx.id,
                                      summary: `${tx.receiptNo} · ${tx.customerName} (${tx.category})`,
                                      amount: tx.totalAmount,
                                      recordedByName: tx.recordedByName,
                                      occurredAt: tx.createdAt,
                                    })
                                  }
                                  className="min-h-[28px] rounded border border-red-200 bg-surface px-2 text-[11px] font-semibold text-signal-danger hover:bg-red-50"
                                >
                                  Hapus
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )
            })
          )}
        </div>
      ) : subTab === 'operasional' ? (
        /* SUB-TAB 4: AUDIT STAF, CHECK-IN MEMBER, ARSIP SHIFT, & BUKU KAS */
        <div className="space-y-6">
          {/* Staff Accountability Summary */}
          <section className="rounded-lg border border-border-subtle bg-surface overflow-hidden">
            <header className="bg-canvas border-b border-border-subtle px-5 py-3">
              <h2 className="text-sm font-bold text-abyssal">
                Rekap Aktivitas per Akun Pencatat
              </h2>
            </header>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border-subtle bg-surface text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    <th className="py-2.5 px-4">Akun Staf / Owner</th>
                    <th className="py-2.5 px-4">Transaksi Tercatat</th>
                    <th className="py-2.5 px-4">Nilai Penjualan</th>
                    <th className="py-2.5 px-4">Pengunjung Harian</th>
                    <th className="py-2.5 px-4">Member Didaftarkan</th>
                    <th className="py-2.5 px-4">Scan Check-In</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle text-xs">
                  {staffAuditSummary.map((row) => (
                    <tr key={row.name} className="hover:bg-canvas/60">
                      <td className="py-2.5 px-4 font-bold text-abyssal">{row.name}</td>
                      <td className="py-2.5 px-4 font-mono">{row.txCount}x</td>
                      <td className="py-2.5 px-4 font-mono font-bold text-abyssal">
                        {formatRupiah(row.txAmount)}
                      </td>
                      <td className="py-2.5 px-4 font-mono">{row.visitCount} org</td>
                      <td className="py-2.5 px-4 font-mono">{row.memberRegistrations} member</td>
                      <td className="py-2.5 px-4 font-mono">{row.checkIns}x</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Check-In Log Grouped */}
          <div className="space-y-4">
            <h2 className="text-base font-bold text-abyssal">
              Riwayat Check-In Member ({allMemberCheckIns.length})
            </h2>
            {groupedCheckIns.map((group) => (
              <section
                key={group.key}
                className="rounded-lg border border-border-subtle bg-surface overflow-hidden"
              >
                <header className="flex items-center justify-between bg-canvas border-b border-border-subtle px-5 py-2.5">
                  <h3 className="text-xs font-bold text-abyssal uppercase tracking-wider">
                    {group.label}
                  </h3>
                  <span className="font-mono text-xs text-ink-muted">{group.items.length}x</span>
                </header>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-border-subtle bg-surface text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                        <th className="py-2 px-4">Waktu</th>
                        <th className="py-2 px-4">Kode</th>
                        <th className="py-2 px-4">Nama Member</th>
                        <th className="py-2 px-4">Metode</th>
                        <th className="py-2 px-4">Dicatat Oleh</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle text-xs">
                      {group.items.map((ci) => (
                        <tr key={ci.id} className="hover:bg-canvas/60">
                          <td className="py-2 px-4 font-mono text-ink-muted whitespace-nowrap">
                            {formatDateTime(ci.visitedAt)}
                          </td>
                          <td className="py-2 px-4 font-mono font-bold text-abyssal">
                            {ci.memberCode}
                          </td>
                          <td className="py-2 px-4 font-semibold text-abyssal">{ci.memberName}</td>
                          <td className="py-2 px-4 font-mono uppercase">{(ci.method || 'qr').toUpperCase()}</td>
                          <td className="py-2 px-4 text-ink-muted">{ci.recordedByName}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}
          </div>

          {/* Closed Shifts Archive */}
          <section className="rounded-lg border border-border-subtle bg-surface overflow-hidden">
            <header className="bg-canvas border-b border-border-subtle px-5 py-3">
              <h2 className="text-sm font-bold text-abyssal">
                Arsip Catatan Shift Kasir ({closedShifts.length})
              </h2>
            </header>
            {closedShifts.length === 0 ? (
              <p className="p-6 text-xs text-ink-muted text-center">
                Belum ada catatan shift.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-border-subtle bg-surface text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                      <th className="py-2.5 px-4">Tanggal / Jam</th>
                      <th className="py-2.5 px-4">Kasir / Staf</th>
                      <th className="py-2.5 px-4">Kas Sistem (Tunai)</th>
                      <th className="py-2.5 px-4">QRIS &amp; Transfer</th>
                      <th className="py-2.5 px-4">Kas Aktual</th>
                      <th className="py-2.5 px-4">Selisih</th>
                      <th className="py-2.5 px-4">Catatan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle text-xs">
                    {closedShifts.map((s) => (
                      <tr key={s.id} className="hover:bg-canvas/60">
                        <td className="py-2.5 px-4 font-mono text-ink-muted whitespace-nowrap">
                          {formatDate(s.openedAt)} · {s.timeRange || '-'}
                        </td>
                        <td className="py-2.5 px-4 font-semibold text-abyssal">
                          {s.cashierName || '-'}
                        </td>
                        <td className="py-2.5 px-4 font-mono">
                          {formatRupiah(s.expectedCash || 0)}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-ink-muted">
                          QRIS {formatRupiah(s.qrisTotal || 0)} · TF{' '}
                          {formatRupiah(s.transferTotal || 0)}
                        </td>
                        <td className="py-2.5 px-4 font-mono font-bold text-abyssal">
                          {formatRupiah(s.actualCash || 0)}
                        </td>
                        <td
                          className={`py-2.5 px-4 font-mono font-bold ${
                            (s.variance || 0) < 0 ? 'text-signal-danger' : 'text-signal-success'
                          }`}
                        >
                          {formatRupiah(s.variance || 0)}
                        </td>
                        <td className="py-2.5 px-4 text-ink-muted">{s.notes || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Manual Ledger */}
          <section className="rounded-lg border border-border-subtle bg-surface overflow-hidden">
            <header className="bg-canvas border-b border-border-subtle px-5 py-3">
              <h2 className="text-sm font-bold text-abyssal">
                Buku Kas Manual ({ledgerEntries.length})
              </h2>
            </header>
            {ledgerEntries.length === 0 ? (
              <p className="p-6 text-xs text-ink-muted text-center">
                Belum ada pemasukan atau pengeluaran manual.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-border-subtle bg-surface text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                      <th className="py-2.5 px-4">Waktu</th>
                      <th className="py-2.5 px-4">Keterangan</th>
                      <th className="py-2.5 px-4">Kategori</th>
                      <th className="py-2.5 px-4">Dicatat Oleh</th>
                      <th className="py-2.5 px-4 text-right">Nominal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle text-xs">
                    {ledgerEntries.map((entry) => (
                      <tr key={entry.id} className="hover:bg-canvas/60">
                        <td className="py-2.5 px-4 font-mono text-ink-muted whitespace-nowrap">
                          {formatDateTime(entry.createdAt)}
                        </td>
                        <td className="py-2.5 px-4 font-semibold text-abyssal">{entry.title}</td>
                        <td className="py-2.5 px-4">{entry.category}</td>
                        <td className="py-2.5 px-4 text-ink-muted">
                          {entry.recordedByName || 'Owner'}
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right font-mono font-bold ${
                            entry.type === 'expense'
                              ? 'text-signal-danger'
                              : 'text-signal-success'
                          }`}
                        >
                          {entry.type === 'expense' ? '-' : '+'}
                          {formatRupiah(entry.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      ) : (
        /* SUB-TAB 5: PERMINTAAN HAPUS STAFF & TONG SAMPAH (RESTORE ONLY, 3-MONTH AUTO PURGE) */
        <div className="space-y-6">
          {/* Staff Delete Requests */}
          <section className="rounded-lg border border-border-subtle bg-surface overflow-hidden">
            <header className="flex flex-wrap items-center justify-between gap-2 bg-canvas border-b border-border-subtle px-5 py-3">
              <div>
                <h2 className="text-sm font-bold text-abyssal">
                  Permintaan Hapus Riwayat dari Staff
                </h2>
                <p className="text-[11px] text-ink-muted">
                  Permintaan yang disetujui otomatis memindahkan data ke Tong Sampah &amp; memperbarui laporan keuangan.
                </p>
              </div>
              <span className="font-mono text-xs font-bold text-abyssal">
                {pendingRequests.length} menunggu
              </span>
            </header>

            {pendingRequests.length === 0 ? (
              <p className="p-6 text-xs text-ink-muted text-center">
                Tidak ada permintaan hapus yang menunggu persetujuan.
              </p>
            ) : (
              <div className="divide-y divide-border-subtle">
                {pendingRequests.map((req) => (
                  <div
                    key={req.id}
                    className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-amber-100 border border-amber-300 px-2 py-0.5 text-[10px] font-bold uppercase text-[#92400E]">
                          {req.targetType === 'visit'
                            ? 'Pengunjung Harian'
                            : req.targetType === 'member_visit'
                              ? 'Check-In Member'
                              : req.targetType === 'ledger_entry'
                                ? 'Catatan Kas'
                                : 'Transaksi / Belanja'}
                        </span>
                        <span className="font-mono text-xs text-ink-muted">
                          {formatDateTime(req.createdAt)}
                        </span>
                      </div>
                      <p className="text-sm font-bold text-abyssal">{req.targetSummary}</p>
                      <p className="text-xs text-abyssal">
                        Nominal:{' '}
                        <span className="font-mono font-bold">{formatRupiah(req.targetAmount)}</span> ·
                        Diajukan oleh: <strong>{req.requestedByName}</strong>
                      </p>
                      <p className="rounded border border-amber-200 bg-[#FEF3C7]/60 px-2.5 py-1.5 text-xs text-[#92400E]">
                        Catatan Staff: &ldquo;{req.reason}&rdquo;
                      </p>
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                      <input
                        type="text"
                        aria-label="Catatan Owner (opsional)"
                        value={reviewNotes[req.id] || ''}
                        onChange={(e) =>
                          setReviewNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                        }
                        placeholder="Catatan Owner (opsional)"
                        className="min-h-[36px] rounded border border-border-subtle bg-canvas px-2.5 text-xs text-abyssal"
                      />
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => handleReviewRequest(req.id, 'rejected')}
                        className="min-h-[36px] rounded border border-border-subtle bg-surface px-3 text-xs font-semibold text-abyssal hover:bg-surface-muted disabled:opacity-60"
                      >
                        Tolak
                      </button>
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => handleReviewRequest(req.id, 'approved')}
                        className="min-h-[36px] rounded bg-brand-primary px-3 text-xs font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
                      >
                        {busyId === req.id ? 'Memproses...' : 'Setujui & Masuk Tong Sampah'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {processedRequests.length > 0 ? (
              <div className="border-t border-border-subtle bg-canvas/50 px-5 py-3">
                <p className="text-[11px] font-bold uppercase tracking-wider text-ink-muted mb-2">
                  Riwayat Keputusan Permintaan ({processedRequests.length})
                </p>
                <div className="max-h-48 overflow-y-auto space-y-1.5 text-xs">
                  {processedRequests.map((req) => (
                    <div
                      key={req.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-border-subtle bg-white px-3 py-2"
                    >
                      <div>
                        <span className="font-semibold text-abyssal">{req.targetSummary}</span>{' '}
                        <span className="text-ink-muted">({req.reason})</span>
                      </div>
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                          req.status === 'approved'
                            ? 'bg-emerald-50 text-[#15803D] border border-emerald-200'
                            : 'bg-red-50 text-[#B91C1C] border border-red-200'
                        }`}
                      >
                        {req.status === 'approved' ? 'Disetujui' : 'Ditolak'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </section>

          {/* Tong Sampah (Restore Only - No Manual Empty Button - 3 Month Retention) */}
          <section className="rounded-lg border border-border-subtle bg-surface overflow-hidden">
            <header className="bg-canvas border-b border-border-subtle px-5 py-3.5 space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-abyssal">
                  Tong Sampah Riwayat ({visibleTrashItems.length})
                </h2>
                <span className="rounded bg-abyssal px-2.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                  Retensi Otomatis 3 Bulan
                </span>
              </div>
              <p className="text-xs text-ink-muted">
                Tong sampah tidak dapat dibersihkan atau dihapus permanen secara manual. Khusus Owner dapat memilih <strong>Pulihkan</strong> untuk mengembalikan data, dan sistem akan membersihkan isi tong sampah secara otomatis setiap 3 bulan.
              </p>
            </header>

            {visibleTrashItems.length === 0 ? (
              <p className="p-8 text-xs text-ink-muted text-center">
                Tong sampah saat ini kosong.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-border-subtle bg-surface text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                      <th className="py-2.5 px-4">Waktu Dihapus</th>
                      <th className="py-2.5 px-4">Ringkasan Data</th>
                      <th className="py-2.5 px-4">Nominal</th>
                      <th className="py-2.5 px-4">Dicatat / Dihapus Oleh</th>
                      <th className="py-2.5 px-4">Alasan</th>
                      <th className="py-2.5 px-4">Bersih Otomatis</th>
                      <th className="py-2.5 px-4 text-right">Pulihkan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle text-xs">
                    {visibleTrashItems.map((item) => {
                      const daysLeft = getTrashDaysUntilPurge(item.deletedAt)
                      const keyId = `${item.targetType}-${item.id}`
                      return (
                        <tr key={keyId} className="hover:bg-canvas/60">
                          <td className="py-2.5 px-4 font-mono text-ink-muted whitespace-nowrap">
                            {formatDateTime(item.deletedAt)}
                          </td>
                          <td className="py-2.5 px-4">
                            <p className="font-bold text-abyssal">{item.title}</p>
                            <p className="text-[11px] text-ink-muted">
                              Waktu kejadian: {formatDateTime(item.occurredAt)}
                            </p>
                          </td>
                          <td className="py-2.5 px-4 font-mono font-bold text-abyssal whitespace-nowrap">
                            {formatRupiah(item.totalAmount)}
                          </td>
                          <td className="py-2.5 px-4 text-ink-muted">
                            <p>Catat: {item.recordedByName || 'Staf Costa Gym'}</p>
                            <p className="text-[11px]">Hapus: {item.deletedByName || 'Owner'}</p>
                          </td>
                          <td className="py-2.5 px-4 text-ink-muted">
                            {item.deleteReason || '-'}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-ink-muted whitespace-nowrap">
                            {daysLeft} hari lagi
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            {item.targetType === 'transaction' &&
                            (item.category === 'Membership' ||
                              String(item.title || '').includes('(Membership)')) ? (
                              <span className="text-[11px] font-medium text-ink-muted">
                                Arsip saja
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={busyId === keyId}
                                onClick={() => handleRestoreTrash(item)}
                                className="min-h-[30px] rounded bg-brand-primary px-3 text-[11px] font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
                              >
                                {busyId === keyId ? 'Memulihkan...' : 'Pulihkan'}
                              </button>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {selectedMember ? (
        <MemberDetailModal
          key={selectedMember.id}
          member={selectedMember}
          lang={lang}
          canEditMembers={canEditMembers}
          onClose={() => setSelectedMemberId(null)}
          onRenew={(m) => {
            setSelectedMemberId(null)
            onRequestRenew?.(m)
          }}
          onUpdatePhoto={async (id, webp) => {
            await memberRepo.updatePhoto(id, webp)
            await onRefresh()
          }}
          onUpdateMember={async (id, payload) => {
            await memberRepo.updateDetails(id, payload)
            await onRefresh()
          }}
          onUpdatePhone={async (id, phone) => {
            await memberRepo.updatePhone(id, phone)
            await onRefresh()
          }}
          onCorrectPeriod={async (id, payload) => {
            await memberRepo.updateAccessPeriod({ memberId: id, isFree: selectedMember?.isFree, ...payload })
            await onRefresh()
          }}
          onDeleteMember={async (id) => {
            await memberRepo.deleteMember(id)
            await onRefresh()
          }}
          onRecordVisit={async (tokenOrCode, options) => {
            const res = await memberRepo.recordVisit(tokenOrCode, options)
            if (res?.status === 'recorded') await onRefresh()
            return res
          }}
        />
      ) : null}

      <DeleteOrRequestModal
        item={deleteTarget}
        profile={profile}
        onClose={() => setDeleteTarget(null)}
        onSuccess={async (msg) => {
          setFeedback({ type: 'success', text: msg })
          await onRefresh()
        }}
      />
    </div>
  )
}
