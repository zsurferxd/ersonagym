import { useCallback, useEffect, useMemo, useState } from 'react'
import AppShell from './components/AppShell'
import MemberCard from './components/MemberCard'
import MemberCheckInPage from './components/MemberCheckInPage'
import ReceiptModal from './components/ReceiptModal'
import ResetConfirmModal from './components/ResetConfirmModal'
import MembersPage from './pages/MembersPage'
import OwnerDashboard from './pages/OwnerDashboard'
import PosPage from './pages/PosPage'
import ShiftPage from './pages/ShiftPage'
import VisitorsPage from './pages/VisitorsPage'
import { ledgerRepo } from './repositories/ledgerRepo'
import { memberRepo } from './repositories/memberRepo'
import { posRepo } from './repositories/posRepo'
import { settingsRepo } from './repositories/settingsRepo'
import { shiftRepo } from './repositories/shiftRepo'
import { visitRepo } from './repositories/visitRepo'
import { getLocalDateKey } from './utils/formatters'
import { t } from './utils/i18n'

function getDefaultMonthRange() {
  const now = new Date()
  const firstDay = new Date(now.getFullYear(), now.getMonth(), 1)
  return {
    startDate: getLocalDateKey(firstDay.toISOString()),
    endDate: getLocalDateKey(now.toISOString()),
  }
}

function loadSnapshot() {
  shiftRepo.syncAutoShifts()
  const settings = settingsRepo.getSettings()
  const activeShift = shiftRepo.getActiveShift()
  return {
    settings,
    members: memberRepo.getAll(),
    expiringMembers: memberRepo.getExpiringSoon(7),
    allVisits: visitRepo.getAll(),
    posCatalog: posRepo.getCatalog(),
    transactions: posRepo.getTransactions(),
    ledger: ledgerRepo.getAll(),
    activeShift,
    shiftSummary: activeShift ? shiftRepo.getShiftSummary(activeShift.id) : null,
    closedShifts: shiftRepo.getClosedShifts(),
  }
}

const VALID_TABS = ['dashboard', 'visitors', 'members', 'pos', 'shift']

function resolveInitialTab(role) {
  const defaultTab = role === 'kasir' ? 'visitors' : 'dashboard'
  if (typeof window === 'undefined') return defaultTab
  const param = new URLSearchParams(window.location.search).get('tab')
  if (!param || !VALID_TABS.includes(param)) return defaultTab
  if (role === 'kasir' && param === 'dashboard') return 'visitors'
  return param
}

export default function App() {
  const [data, setData] = useState(() => loadSnapshot())
  const [activeTab, setActiveTab] = useState(() =>
    resolveInitialTab(data.settings.demoRole)
  )
  const [dashboardRange, setDashboardRange] = useState(() => ({
    preset: 'month',
    ...getDefaultMonthRange(),
  }))
  const [receiptState, setReceiptState] = useState({
    key: 0,
    transaction: null,
    draftReceipt: null,
    phone: '',
  })
  const [resetDialogOpen, setResetDialogOpen] = useState(false)

  const cardCodeParam = useMemo(() => {
    if (typeof window === 'undefined') return null
    return new URLSearchParams(window.location.search).get('card')
  }, [])

  const checkInCodeParam = useMemo(() => {
    if (typeof window === 'undefined') return null
    return new URLSearchParams(window.location.search).get('checkin')
  }, [])

  const refresh = useCallback(() => {
    setData(loadSnapshot())
  }, [])

  const navigateToTab = useCallback(
    (nextTab) => {
      if (!VALID_TABS.includes(nextTab)) return
      setActiveTab((prev) => {
        if (prev === nextTab) return prev
        if (typeof window !== 'undefined') {
          const url = new URL(window.location.href)
          url.searchParams.set('tab', nextTab)
          window.history.pushState({ tab: nextTab }, '', url)
        }
        return nextTab
      })
    },
    []
  )

  useEffect(() => {
    if (typeof window === 'undefined' || cardCodeParam || checkInCodeParam) return undefined
    const url = new URL(window.location.href)
    if (!url.searchParams.get('tab')) {
      url.searchParams.set('tab', activeTab)
      window.history.replaceState({ tab: activeTab }, '', url)
    }

    const handlePopState = (e) => {
      const next = e.state?.tab || resolveInitialTab(data.settings.demoRole)
      if (data.settings.demoRole === 'kasir' && next === 'dashboard') {
        setActiveTab('visitors')
      } else if (VALID_TABS.includes(next)) {
        setActiveTab(next)
      }
    }

    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [activeTab, cardCodeParam, checkInCodeParam, data.settings.demoRole])

  useEffect(() => {
    const timer = setInterval(() => {
      refresh()
    }, 30000)
    return () => clearInterval(timer)
  }, [refresh])

  const dashboardMetrics = useMemo(() => {
    const { startDate, endDate } = dashboardRange
    const transactionsInRange = data.transactions.filter((tx) => {
      const key = getLocalDateKey(tx.createdAt)
      return key >= startDate && key <= endDate
    })
    return {
      revenue: posRepo.getRevenueSummary(startDate, endDate),
      series: posRepo.getRevenueSeries(startDate, endDate),
      ledgerEntries: ledgerRepo.getInRange(startDate, endDate),
      transactionsInRange,
      visitorCount: visitRepo.getVisitorCountInRange(startDate, endDate),
      walkInVisitsInRange: visitRepo.getVisitsInRange(startDate, endDate),
      memberVisitsInRange: memberRepo.getVisitsInRange(startDate, endDate),
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dashboardRange, data.transactions, data.allVisits, data.ledger, data.members])

  const handleRecordMemberVisit = useCallback(
    (codeOrId, options) => {
      const res = memberRepo.recordVisit(codeOrId, options)
      refresh()
      return res
    },
    [refresh]
  )

  // Public QR Check-in Route (?checkin=ERS-001)
  if (checkInCodeParam) {
    return (
      <MemberCheckInPage
        lang={data.settings.language}
        memberCode={checkInCodeParam}
        onCheckIn={handleRecordMemberVisit}
      />
    )
  }

  // Public 3:4 Member Card Route (?card=ERS-001)
  if (cardCodeParam) {
    const cardMember = memberRepo.getByCode(cardCodeParam)
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#FBFBFA] p-4">
        {cardMember ? (
          <div className="w-full max-w-xs space-y-4">
            <MemberCard member={cardMember} />
            <a
              href="/"
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-lg border border-[#E4E4E7] bg-white text-xs font-semibold text-[#121512] hover:bg-[#F4F4F5]"
            >
              Kembali ke Sistem Ersona Gym
            </a>
          </div>
        ) : (
          <div className="w-full max-w-xs rounded-xl border border-[#E4E4E7] bg-white p-6 text-center">
            <p className="text-sm font-bold text-[#121512]">Kartu Member Tidak Ditemukan</p>
            <p className="mt-1 text-xs text-[#52525B]">Kode: {cardCodeParam}</p>
            <a
              href="/"
              className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center rounded-lg bg-[#A84805] text-xs font-semibold text-white"
            >
              Kembali
            </a>
          </div>
        )}
      </div>
    )
  }

  const handleChangeRole = (role) => {
    settingsRepo.setDemoRole(role)
    if (role === 'kasir' && activeTab === 'dashboard') {
      navigateToTab('visitors')
    }
    refresh()
  }

  const handleChangeLang = (lang) => {
    settingsRepo.setLanguage(lang)
    refresh()
  }

  const handleConfirmReset = () => {
    settingsRepo.resetDemoData()
    setResetDialogOpen(false)
    navigateToTab('dashboard')
    refresh()
  }

  const handleCreateMember = (payload, onConfirmed) => {
    const durationMonths = Math.max(1, Number(payload.months) || 1)
    const unitPrice = data.settings.memberMonthlyPrice
    const lang = data.settings.language
    setReceiptState((prev) => ({
      key: prev.key + 1,
      transaction: null,
      phone: payload.phone || '',
      draftReceipt: {
        phone: payload.phone || '',
        successMessage: t(lang, 'memberRecordedSuccess'),
        previewTransaction: {
          receiptNo: 'PREVIEW',
          createdAt: new Date().toISOString(),
          customerName: payload.name.trim(),
          paymentMethod: payload.paymentMethod,
          items: [
            {
              name: `Membership Baru (${durationMonths} Bulan)`,
              qty: durationMonths,
              price: unitPrice,
            },
          ],
          totalAmount: durationMonths * unitPrice,
        },
        onConfirm: () => {
          const { transaction } = memberRepo.create(payload)
          refresh()
          onConfirmed?.()
          return transaction
        },
      },
    }))
  }

  const handleRenewMember = (payload, onConfirmed) => {
    const durationMonths = Math.max(1, Number(payload.months) || 1)
    const unitPrice = data.settings.memberMonthlyPrice
    const targetMember = data.members.find((m) => m.id === payload.memberId)
    const lang = data.settings.language
    setReceiptState((prev) => ({
      key: prev.key + 1,
      transaction: null,
      phone: targetMember?.phone || '',
      draftReceipt: {
        phone: targetMember?.phone || '',
        successMessage: t(lang, 'memberRecordedSuccess'),
        previewTransaction: {
          receiptNo: 'PREVIEW',
          createdAt: new Date().toISOString(),
          customerName: targetMember?.name || 'Member',
          paymentMethod: payload.paymentMethod,
          items: [
            {
              name: `Perpanjang Membership (${durationMonths} Bulan)`,
              qty: durationMonths,
              price: unitPrice,
            },
          ],
          totalAmount: durationMonths * unitPrice,
        },
        onConfirm: () => {
          const { transaction } = memberRepo.renew(payload)
          refresh()
          onConfirmed?.()
          return transaction
        },
      },
    }))
  }

  const handleUpdateMemberPhoto = (memberId, photoWebp) => {
    memberRepo.updatePhoto(memberId, photoWebp)
    refresh()
  }

  const handleCreateWalkIn = (payload, onConfirmed) => {
    const count = Math.max(1, Number(payload.qty) || 1)
    const unitPrice = data.settings.walkinPrice
    const labelName = payload.visitorName?.trim() || 'Pengunjung Harian'
    const lang = data.settings.language
    setReceiptState((prev) => ({
      key: prev.key + 1,
      transaction: null,
      phone: '',
      draftReceipt: {
        phone: '',
        successMessage: t(lang, 'visitorRecordedSuccess'),
        previewTransaction: {
          receiptNo: 'PREVIEW',
          createdAt: new Date().toISOString(),
          customerName: labelName,
          paymentMethod: payload.paymentMethod,
          items: [
            {
              name: 'Tiket Harian Gym',
              qty: count,
              price: unitPrice,
            },
          ],
          totalAmount: count * unitPrice,
        },
        onConfirm: () => {
          const { transaction } = visitRepo.createWalkIn(payload)
          refresh()
          onConfirmed?.()
          return transaction
        },
      },
    }))
  }

  const handleAddMenu = (payload) => {
    posRepo.addCatalogItem(payload)
    refresh()
  }

  const handleCheckoutPos = ({ customerName, paymentMethod, qrisProofWebp, items }, onConfirmed) => {
    const totalAmount = items.reduce((sum, item) => sum + item.price * item.qty, 0)
    const lang = data.settings.language
    setReceiptState((prev) => ({
      key: prev.key + 1,
      transaction: null,
      phone: '',
      draftReceipt: {
        phone: '',
        successMessage: t(lang, 'transactionRecordedSuccess'),
        previewTransaction: {
          receiptNo: 'PREVIEW',
          createdAt: new Date().toISOString(),
          customerName,
          paymentMethod,
          items,
          totalAmount,
        },
        onConfirm: () => {
          const transaction = posRepo.recordTransaction({
            category: 'Belanja',
            customerName,
            paymentMethod,
            qrisProofWebp,
            items,
          })
          refresh()
          onConfirmed?.()
          return transaction
        },
      },
    }))
  }

  const handleOpenShift = (payload) => {
    const shift = shiftRepo.openShift(payload)
    refresh()
    return shift
  }

  const handleCloseShift = (payload) => {
    const closed = shiftRepo.closeActiveShift(payload)
    refresh()
    return closed
  }

  const handleUpdatePricing = (payload) => {
    settingsRepo.updatePricing(payload)
    refresh()
  }

  const handleAddLedgerEntry = (payload) => {
    ledgerRepo.addEntry(payload)
    refresh()
  }

  const handleAttachVisitQris = (visitId, qrisProofWebp) => {
    visitRepo.attachQrisProof(visitId, qrisProofWebp)
    refresh()
  }

  const handleAttachTxQris = (txId, qrisProofWebp) => {
    posRepo.attachQrisProof(txId, qrisProofWebp)
    refresh()
  }

  const lang = data.settings.language

  return (
    <AppShell
      activeTab={activeTab}
      onSelectTab={navigateToTab}
      demoRole={data.settings.demoRole}
      onChangeRole={handleChangeRole}
      lang={lang}
      onChangeLang={handleChangeLang}
      onRequestReset={() => setResetDialogOpen(true)}
      activeShift={data.activeShift}
    >
      {activeTab === 'dashboard' && data.settings.demoRole === 'owner' && (
        <OwnerDashboard
          lang={lang}
          range={dashboardRange}
          onChangeRange={setDashboardRange}
          revenue={dashboardMetrics.revenue}
          series={dashboardMetrics.series}
          ledgerEntries={dashboardMetrics.ledgerEntries}
          transactionsInRange={dashboardMetrics.transactionsInRange}
          onAddLedgerEntry={handleAddLedgerEntry}
          visitorCount={dashboardMetrics.visitorCount}
          walkInVisitsInRange={dashboardMetrics.walkInVisitsInRange}
          memberVisitsInRange={dashboardMetrics.memberVisitsInRange}
          activeShift={data.activeShift}
          shiftSummary={data.shiftSummary}
          pricing={{
            walkinPrice: data.settings.walkinPrice,
            memberMonthlyPrice: data.settings.memberMonthlyPrice,
          }}
          onUpdatePricing={handleUpdatePricing}
          onNavigate={navigateToTab}
        />
      )}

      {activeTab === 'visitors' && (
        <VisitorsPage
          lang={lang}
          allVisits={data.allVisits}
          walkinPrice={data.settings.walkinPrice}
          onCreateWalkIn={handleCreateWalkIn}
          onAttachVisitQris={handleAttachVisitQris}
        />
      )}

      {activeTab === 'members' && (
        <MembersPage
          lang={lang}
          members={data.members}
          expiringMembers={data.expiringMembers}
          memberMonthlyPrice={data.settings.memberMonthlyPrice}
          onCreateMember={handleCreateMember}
          onRenewMember={handleRenewMember}
          onUpdateMemberPhoto={handleUpdateMemberPhoto}
          onRecordVisit={handleRecordMemberVisit}
        />
      )}

      {activeTab === 'pos' && (
        <PosPage
          lang={lang}
          catalog={data.posCatalog}
          transactions={data.transactions}
          onAddMenu={handleAddMenu}
          onCheckoutPos={handleCheckoutPos}
          onViewReceipt={(tx) =>
            setReceiptState((prev) => ({
              key: prev.key + 1,
              transaction: tx,
              draftReceipt: null,
              phone: '',
            }))
          }
          onAttachTxQris={handleAttachTxQris}
        />
      )}

      {activeTab === 'shift' && (
        <ShiftPage
          lang={lang}
          demoRole={data.settings.demoRole}
          activeShift={data.activeShift}
          shiftSummary={data.shiftSummary}
          closedShifts={data.closedShifts}
          onOpenShift={handleOpenShift}
          onCloseShift={handleCloseShift}
        />
      )}

      <ReceiptModal
        key={receiptState.key}
        lang={lang}
        transaction={receiptState.transaction}
        draftReceipt={receiptState.draftReceipt}
        defaultPhone={receiptState.phone}
        onClose={() =>
          setReceiptState((prev) => ({
            key: prev.key + 1,
            transaction: null,
            draftReceipt: null,
            phone: '',
          }))
        }
      />

      <ResetConfirmModal
        open={resetDialogOpen}
        onConfirm={handleConfirmReset}
        onCancel={() => setResetDialogOpen(false)}
      />
    </AppShell>
  )
}
