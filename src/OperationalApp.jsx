import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppShell } from './components/AppShell'
import { MemberCheckInPage } from './components/MemberCheckInPage'
import { ReceiptModal } from './components/ReceiptModal'
import { supabase } from './lib/supabase'
import { LoginPage } from './pages/LoginPage'
import { MembersPage } from './pages/MembersPage'
import { OwnerDashboard } from './pages/OwnerDashboard'
import { PosPage } from './pages/PosPage'
import { ShiftPage } from './pages/ShiftPage'
import { VisitorsPage } from './pages/VisitorsPage'
import { authRepo, hasStaffPermission } from './repositories/authRepo'
import { ledgerRepo } from './repositories/ledgerRepo'
import { memberRepo } from './repositories/memberRepo'
import { posRepo } from './repositories/posRepo'
import { settingsRepo } from './repositories/settingsRepo'
import { shiftRepo } from './repositories/shiftRepo'
import { visitRepo } from './repositories/visitRepo'
import { resolveAppRoute } from './utils/domainRouter'
import { t } from './utils/i18n'
import {
  connectSerialScanner,
  extractMemberToken,
  playScanBeep,
  requestDesktopNotificationPermission,
  showScanDesktopNotification,
} from './utils/scannerService'

export default function OperationalApp() {
  const [routeInfo, setRouteInfo] = useState(() => resolveAppRoute())
  const [lang, setLang] = useState(() => settingsRepo.getLanguage())

  const [authReady, setAuthReady] = useState(false)
  const [sessionState, setSessionState] = useState(null)

  const [dataLoading, setDataLoading] = useState(false)
  const [dataError, setDataError] = useState('')
  const [settings, setSettings] = useState({
    businessName: 'Costa Gym',
    walkinPrice: 30000,
    memberMonthlyPrice: 175000,
    language: lang,
  })
  const [members, setMembers] = useState([])
  const [visits, setVisits] = useState([])
  const [transactions, setTransactions] = useState([])
  const [catalog, setCatalog] = useState([])
  const [ledgerEntries, setLedgerEntries] = useState([])
  const [activeShift, setActiveShift] = useState(null)
  const [closedShifts, setClosedShifts] = useState([])

  const [activeTab, setActiveTab] = useState('dashboard')
  const [receiptState, setReceiptState] = useState(null)

  const [scannerConnected, setScannerConnected] = useState(false)
  const [scannerBusy, setScannerBusy] = useState(false)
  const [scannerError, setScannerError] = useState('')
  const [scanBanner, setScanBanner] = useState(null)
  const [notificationPermission, setNotificationPermission] = useState(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported'
  )

  const serialConnRef = useRef(null)
  const lastScanRef = useRef({ token: '', at: 0 })
  const scanInFlightRef = useRef(false)
  const bannerTimerRef = useRef(null)
  const profile = sessionState?.profile || null

  const canDashboard = useMemo(() => hasStaffPermission(profile, 'dashboard'), [profile])
  const canShiftHistory = useMemo(
    () => hasStaffPermission(profile, 'view_shift_history'),
    [profile]
  )
  const effectiveTab =
    profile && !canDashboard && activeTab === 'dashboard' ? 'visitors' : activeTab

  useEffect(() => {
    const onPopState = () => setRouteInfo(resolveAppRoute())
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const loadOperationalData = useCallback(async (staffProfile) => {
    if (!staffProfile) return
    setDataLoading(true)
    setDataError('')
    try {
      const allowDashboard = hasStaffPermission(staffProfile, 'dashboard')
      const allowShiftArchive = hasStaffPermission(staffProfile, 'view_shift_history')

      const [
        nextSettings,
        nextMembers,
        nextVisits,
        nextTransactions,
        nextCatalog,
        nextLedger,
        nextActiveShift,
        nextClosedShifts,
      ] = await Promise.all([
        settingsRepo.getSettings(),
        memberRepo.getAll(),
        visitRepo.getAll(),
        posRepo.getTransactions(),
        posRepo.getCatalog(),
        allowDashboard ? ledgerRepo.getAll() : Promise.resolve([]),
        shiftRepo.getActiveShift(),
        allowShiftArchive ? shiftRepo.getClosedShifts() : Promise.resolve([]),
      ])

      setSettings(nextSettings)
      setMembers(nextMembers)
      setVisits(nextVisits)
      setTransactions(nextTransactions)
      setCatalog(nextCatalog)
      setLedgerEntries(nextLedger)
      setActiveShift(nextActiveShift)
      setClosedShifts(nextClosedShifts)
    } catch (err) {
      setDataError(err.message || 'Gagal memuat data server Costa Gym.')
    } finally {
      setDataLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true

    authRepo
      .getSessionProfile()
      .then((res) => {
        if (!active) return
        setSessionState(res)
        if (res?.profile) {
          setActiveTab(hasStaffPermission(res.profile, 'dashboard') ? 'dashboard' : 'visitors')
          loadOperationalData(res.profile)
        }
      })
      .finally(() => {
        if (active) setAuthReady(true)
      })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        setSessionState(null)
        setMembers([])
        setVisits([])
        setTransactions([])
        setLedgerEntries([])
        setActiveShift(null)
        setClosedShifts([])
      }
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [loadOperationalData])

  const refreshAll = useCallback(async () => {
    if (!profile) return
    await loadOperationalData(profile)
  }, [profile, loadOperationalData])

  const handleToggleLang = () => {
    const next = settingsRepo.setLanguage(lang === 'id' ? 'en' : 'id')
    setLang(next)
  }

  const handleSignIn = async (username, password) => {
    const res = await authRepo.signInWithUsername(username, password)
    setSessionState(res)
    setActiveTab(hasStaffPermission(res.profile, 'dashboard') ? 'dashboard' : 'visitors')
    await loadOperationalData(res.profile)
  }

  const handleSignOut = async () => {
    if (serialConnRef.current) {
      await serialConnRef.current.disconnect().catch(() => {})
      serialConnRef.current = null
      setScannerConnected(false)
    }
    await authRepo.signOut()
    setSessionState(null)
  }

  const handleDeskQrScan = useCallback(
    async (rawInput) => {
      if (!profile) return
      const token = extractMemberToken(rawInput)
      if (!token) return

      const now = Date.now()
      if (token === lastScanRef.current.token && now - lastScanRef.current.at < 1500) {
        return
      }
      if (scanInFlightRef.current) return

      lastScanRef.current = { token, at: now }
      scanInFlightRef.current = true
      setScannerError('')

      try {
        const res = await memberRepo.recordVisit(token, { method: 'qr', force: true })

        if (res.status === 'not_found') {
          playScanBeep('error')
        } else if (res.status === 'already_checked_in' || res.memberStatus === 'expired') {
          playScanBeep('already')
        } else {
          playScanBeep('success')
        }

        showScanDesktopNotification(res)
        setScanBanner({
          ...res,
          rawInput: token,
          scannedAt: new Date().toISOString(),
        })

        if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current)
        bannerTimerRef.current = setTimeout(() => {
          setScanBanner(null)
        }, 12000)

        if (res.status === 'recorded') {
          memberRepo
            .getAll()
            .then((nextMembers) => setMembers(nextMembers))
            .catch(() => {})
        }
      } catch (err) {
        playScanBeep('error')
        setScannerError(err.message || 'Gagal memproses hasil scan QR.')
      } finally {
        scanInFlightRef.current = false
      }
    },
    [profile]
  )

  const handleConnectScanner = async () => {
    setScannerBusy(true)
    setScannerError('')
    try {
      const perm = await requestDesktopNotificationPermission()
      setNotificationPermission(perm)

      const conn = await connectSerialScanner({
        onScan: (line) => handleDeskQrScan(line),
        onDisconnect: () => {
          serialConnRef.current = null
          setScannerConnected(false)
        },
      })
      serialConnRef.current = conn
      setScannerConnected(true)
    } catch (err) {
      if (err?.name !== 'NotFoundError') {
        setScannerError(err.message || 'Gagal menghubungkan scanner COM.')
      }
    } finally {
      setScannerBusy(false)
    }
  }

  const handleDisconnectScanner = async () => {
    setScannerBusy(true)
    try {
      await serialConnRef.current?.disconnect()
    } finally {
      serialConnRef.current = null
      setScannerConnected(false)
      setScannerBusy(false)
    }
  }

  const handleEnableNotifications = async () => {
    const perm = await requestDesktopNotificationPermission()
    setNotificationPermission(perm)
  }

  useEffect(() => {
    if (!profile || routeInfo.route !== 'admin_app') return undefined

    let buffer = ''
    let lastKeyAt = 0

    const onKeyDown = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const active = document.activeElement
      const tag = active?.tagName
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        active?.isContentEditable
      ) {
        return
      }

      const now = Date.now()
      if (now - lastKeyAt > 110) {
        buffer = ''
      }
      lastKeyAt = now

      if (e.key === 'Enter') {
        if (buffer.trim().length >= 6) {
          e.preventDefault()
          const scanned = buffer.trim()
          buffer = ''
          handleDeskQrScan(scanned)
        } else {
          buffer = ''
        }
        return
      }

      if (e.key.length === 1) {
        buffer += e.key
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [profile, routeInfo.route, handleDeskQrScan])

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current)
      serialConnRef.current?.disconnect().catch(() => {})
    }
  }, [])

  if (!authReady) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center p-6">
        <p className="text-sm font-semibold text-ink-muted">{t(lang, 'loadingData')}</p>
      </div>
    )
  }

  if (!profile) {
    return <LoginPage onSignIn={handleSignIn} lang={lang} onToggleLang={handleToggleLang} />
  }

  if (routeInfo.route === 'staff_checkin' && routeInfo.checkInToken) {
    return (
      <MemberCheckInPage
        tokenOrCode={routeInfo.checkInToken}
        lang={lang}
        onCheckedIn={() => refreshAll()}
        onGoToMembers={() => {
          window.history.replaceState({}, '', '/')
          setRouteInfo(resolveAppRoute())
          setActiveTab('members')
        }}
        onBackToApp={() => {
          window.history.replaceState({}, '', '/')
          setRouteInfo(resolveAppRoute())
        }}
      />
    )
  }

  const handlePreviewReceipt = ({ draftTransaction, onConfirm, defaultWhatsappPhone = '' }) => {
    const previewTx = draftTransaction.createdAt
      ? draftTransaction
      : { ...draftTransaction, createdAt: new Date().toISOString() }
    setReceiptState({
      transaction: previewTx,
      defaultWhatsappPhone,
      onConfirm: async () => {
        const res = await onConfirm()
        setReceiptState({
          transaction: res.transaction,
          defaultWhatsappPhone: res.whatsappPhone || defaultWhatsappPhone,
          onConfirm: null,
        })
      },
    })
  }

  const handleOpenSavedReceipt = (tx) => {
    setReceiptState({
      transaction: tx,
      defaultWhatsappPhone: '',
      onConfirm: null,
    })
  }

  return (
    <>
      <AppShell
        activeTab={effectiveTab}
        onSelectTab={setActiveTab}
        profile={profile}
        onSignOut={handleSignOut}
        activeShift={activeShift}
        lang={lang}
        onToggleLang={handleToggleLang}
        scannerConnected={scannerConnected}
        scannerBusy={scannerBusy}
        onConnectScanner={handleConnectScanner}
        onDisconnectScanner={handleDisconnectScanner}
        notificationPermission={notificationPermission}
        onEnableNotifications={handleEnableNotifications}
        scanBanner={scanBanner}
        onDismissScanBanner={() => setScanBanner(null)}
        scannerError={scannerError}
      >
        {dataLoading && members.length === 0 && visits.length === 0 && transactions.length === 0 ? (
          <div className="rounded-lg border border-border-subtle bg-surface p-10 text-center text-sm font-medium text-ink-muted">
            {t(lang, 'loadingData')}
          </div>
        ) : dataError ? (
          <div className="rounded-lg border border-red-200 bg-surface p-8 text-center space-y-3">
            <p className="text-sm font-semibold text-signal-danger">{dataError}</p>
            <button
              type="button"
              onClick={refreshAll}
              className="min-h-[40px] rounded-md bg-brand-primary px-4 text-xs font-semibold text-white hover:bg-brand-primary-hover"
            >
              {t(lang, 'retry')}
            </button>
          </div>
        ) : effectiveTab === 'dashboard' && canDashboard ? (
          <OwnerDashboard
            lang={lang}
            profile={profile}
            settings={settings}
            members={members}
            visits={visits}
            transactions={transactions}
            ledgerEntries={ledgerEntries}
            activeShift={activeShift}
            onNavigate={setActiveTab}
            onRefresh={refreshAll}
          />
        ) : effectiveTab === 'visitors' ? (
          <VisitorsPage
            lang={lang}
            settings={settings}
            visits={visits}
            onRefresh={refreshAll}
            onPreviewReceipt={handlePreviewReceipt}
          />
        ) : effectiveTab === 'members' ? (
          <MembersPage
            lang={lang}
            profile={profile}
            settings={settings}
            members={members}
            visits={visits}
            onRefresh={refreshAll}
            onPreviewReceipt={handlePreviewReceipt}
          />
        ) : effectiveTab === 'pos' ? (
          <PosPage
            lang={lang}
            profile={profile}
            catalog={catalog}
            transactions={transactions}
            onRefresh={refreshAll}
            onPreviewReceipt={handlePreviewReceipt}
            onOpenSavedReceipt={handleOpenSavedReceipt}
          />
        ) : (
          <ShiftPage
            lang={lang}
            profile={profile}
            activeShift={activeShift}
            closedShifts={canShiftHistory ? closedShifts : []}
            transactions={transactions}
            onRefresh={refreshAll}
          />
        )}
      </AppShell>

      {receiptState?.transaction ? (
        <ReceiptModal
          key={`${receiptState.transaction.receiptNo || 'draft'}-${receiptState.transaction.createdAt || ''}`}
          transaction={receiptState.transaction}
          lang={lang}
          defaultWhatsappPhone={receiptState.defaultWhatsappPhone || ''}
          onConfirm={receiptState.onConfirm || undefined}
          onClose={() => setReceiptState(null)}
        />
      ) : null}
    </>
  )
}
