import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppShell } from './components/AppShell'
import { MemberCheckInPage } from './components/MemberCheckInPage'
import { ReceiptModal } from './components/ReceiptModal'
import { supabase } from './lib/supabase'
import { DataPage } from './pages/DataPage'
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
import { DEFAULT_WA_RECEIPT_TEMPLATE, settingsRepo } from './repositories/settingsRepo'
import { shiftRepo } from './repositories/shiftRepo'
import { trashRepo } from './repositories/trashRepo'
import { visitRepo } from './repositories/visitRepo'
import { getPublicMemberCardUrl, resolveAppRoute } from './utils/domainRouter'
import { t } from './utils/i18n'
import { useHistoryBack } from './utils/useHistoryBack'
import {
  connectSerialScanner,
  extractMemberToken,
  playScanBeep,
  requestDesktopNotificationPermission,
  showScanDesktopNotification,
} from './utils/scannerService'

const VALID_TABS = ['dashboard', 'visitors', 'members', 'pos', 'shift', 'data']

function getInitialTabFromUrl() {
  if (typeof window === 'undefined') return 'dashboard'
  const param = new URLSearchParams(window.location.search).get('tab')
  return param && VALID_TABS.includes(param) ? param : 'dashboard'
}

export default function OperationalApp() {
  const [routeInfo, setRouteInfo] = useState(() => resolveAppRoute())
  const lang = 'id'

  const [authReady, setAuthReady] = useState(false)
  const [sessionState, setSessionState] = useState(null)

  const [dataLoading, setDataLoading] = useState(false)
  const [initialLoaded, setInitialLoaded] = useState(false)
  const [dataError, setDataError] = useState('')
  const [settings, setSettings] = useState({
    businessName: 'Costa Gym',
    walkinPrice: 30000,
    memberMonthlyPrice: 175000,
    waReceiptTemplate: DEFAULT_WA_RECEIPT_TEMPLATE,
    lastRetentionCleanupAt: null,
    language: lang,
  })
  const [members, setMembers] = useState([])
  const [visits, setVisits] = useState([])
  const [transactions, setTransactions] = useState([])
  const [catalog, setCatalog] = useState([])
  const [ledgerEntries, setLedgerEntries] = useState([])
  const [activeShift, setActiveShift] = useState(null)
  const [closedShifts, setClosedShifts] = useState([])
  const [deletionRequests, setDeletionRequests] = useState([])
  const [trashItems, setTrashItems] = useState({ visits: [], transactions: [], items: [] })

  const [pendingRenewMemberId, setPendingRenewMemberId] = useState(null)
  const [activeTab, setActiveTab] = useState(() => getInitialTabFromUrl())
  const [receiptState, setReceiptState] = useState(null)

  useHistoryBack(Boolean(receiptState), () => setReceiptState(null), 'receipt')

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
  const activeSyncRef = useRef(null)
  const queuedSyncRef = useRef(null)
  const activeUserIdRef = useRef(null)
  const lastSyncAtRef = useRef(0)
  const realtimeTimerRef = useRef(null)
  const profile = sessionState?.profile || null

  const canDashboard = useMemo(() => hasStaffPermission(profile, 'dashboard'), [profile])
  const canShiftHistory = useMemo(
    () => hasStaffPermission(profile, 'view_shift_history'),
    [profile]
  )
  const isOwner = profile?.role === 'owner'
  const effectiveTab = useMemo(() => {
    if (!profile) return activeTab
    if (!isOwner && activeTab === 'data') {
      return canDashboard ? 'dashboard' : 'visitors'
    }
    if (!canDashboard && activeTab === 'dashboard') {
      return 'visitors'
    }
    return activeTab
  }, [profile, isOwner, canDashboard, activeTab])

  const pendingDeleteCount = useMemo(
    () => deletionRequests.filter((r) => r.status === 'pending').length,
    [deletionRequests]
  )

  const navigateToTab = useCallback((nextTab) => {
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
  }, [])

  useEffect(() => {
    if (typeof window !== 'undefined' && routeInfo.route === 'admin_app') {
      const url = new URL(window.location.href)
      if (!url.searchParams.get('tab')) {
        url.searchParams.set('tab', effectiveTab)
        window.history.replaceState({ tab: effectiveTab }, '', url)
      } else if (!window.history.state?.tab) {
        window.history.replaceState({ tab: effectiveTab }, '', window.location.href)
      }
    }
  }, [routeInfo.route, effectiveTab])

  useEffect(() => {
    const onPopState = (e) => {
      setRouteInfo(resolveAppRoute())
      if (e.state?.tab && VALID_TABS.includes(e.state.tab)) {
        setActiveTab(e.state.tab)
        return
      }
      const param = new URLSearchParams(window.location.search).get('tab')
      if (param && VALID_TABS.includes(param)) {
        setActiveTab(param)
      }
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const loadOperationalData = useCallback(async (staffProfile, { silent = false } = {}) => {
    if (!staffProfile) return null

    if (activeSyncRef.current) {
      queuedSyncRef.current = queuedSyncRef.current
        ? { silent: queuedSyncRef.current.silent && silent }
        : { silent }
      await activeSyncRef.current
      if (activeSyncRef.current) {
        return await activeSyncRef.current
      }
      return null
    }

    const runSync = async (initialSilent) => {
      let currentSilent = initialSilent
      while (true) {
        if (!currentSilent) {
          setDataLoading(true)
          setDataError('')
        }
        try {
          const allowDashboard = hasStaffPermission(staffProfile, 'dashboard')
          const allowShiftArchive = hasStaffPermission(staffProfile, 'view_shift_history')
          const allowOwner = staffProfile.role === 'owner'

          const freshProfile = await authRepo.refreshCurrentProfile(staffProfile.id)
          if (!freshProfile) {
            activeUserIdRef.current = null
            queuedSyncRef.current = null
            await authRepo.signOut()
            setSessionState(null)
            setInitialLoaded(false)
            break
          }

          if (
            freshProfile.role !== staffProfile.role ||
            freshProfile.fullName !== staffProfile.fullName ||
            freshProfile.username !== staffProfile.username ||
            JSON.stringify(freshProfile.permissions) !== JSON.stringify(staffProfile.permissions)
          ) {
            setSessionState((prev) => (prev ? { ...prev, profile: freshProfile } : prev))
          }

          const nextSettings = await settingsRepo.getSettings()
          if (!currentSilent) {
            await trashRepo.runClientRetentionCleanup(nextSettings.lastRetentionCleanupAt)
              .catch((err) => console.error('Pembersihan retensi gagal:', err.message))
          }

          const [
            nextMembers,
            nextVisits,
            nextTransactions,
            nextCatalog,
            nextLedger,
            nextActiveShift,
            nextClosedShifts,
            nextRequests,
            nextTrash,
          ] = await Promise.all([
            memberRepo.getAll(),
            visitRepo.getAll(),
            posRepo.getTransactions(),
            posRepo.getCatalog(),
            allowDashboard ? ledgerRepo.getAll() : Promise.resolve([]),
            shiftRepo.getActiveShift(),
            allowShiftArchive ? shiftRepo.getClosedShifts() : Promise.resolve([]),
            allowOwner ? trashRepo.getDeletionRequests() : Promise.resolve([]),
            allowOwner
              ? trashRepo.getTrashItems()
              : Promise.resolve({
                  visits: [],
                  transactions: [],
                  memberVisits: [],
                  ledgerEntries: [],
                  items: [],
                }),
          ])

          if (activeUserIdRef.current !== staffProfile.id) {
            break
          }

          setSettings(nextSettings)
          setMembers(nextMembers)
          setVisits(nextVisits)
          setTransactions(nextTransactions)
          setCatalog(nextCatalog)
          setLedgerEntries(nextLedger)
          setActiveShift(nextActiveShift)
          setClosedShifts(nextClosedShifts)
          setDeletionRequests(nextRequests)
          setTrashItems(nextTrash)
          setInitialLoaded(true)
          lastSyncAtRef.current = Date.now()
        } catch (err) {
          if (!currentSilent) {
            setDataError(err.message || 'Gagal memuat data server Costa Gym.')
          }
        } finally {
          if (!currentSilent) {
            setDataLoading(false)
          }
        }

        if (queuedSyncRef.current && activeUserIdRef.current === staffProfile.id) {
          currentSilent = queuedSyncRef.current.silent
          queuedSyncRef.current = null
        } else {
          queuedSyncRef.current = null
          break
        }
      }
      return null
    }

    const promise = runSync(silent).finally(() => {
      activeSyncRef.current = null
    })
    activeSyncRef.current = promise
    return await promise
  }, [])

  useEffect(() => {
    let active = true

    authRepo
      .getSessionProfile()
      .then((res) => {
        if (!active) return
        activeUserIdRef.current = res?.profile?.id || null
        setSessionState(res)
        if (res?.profile) {
          const urlTab =
            typeof window !== 'undefined'
              ? new URLSearchParams(window.location.search).get('tab')
              : null
          const defaultTab = hasStaffPermission(res.profile, 'dashboard') ? 'dashboard' : 'visitors'
          setActiveTab(urlTab && VALID_TABS.includes(urlTab) ? urlTab : defaultTab)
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
        activeUserIdRef.current = null
        queuedSyncRef.current = null
        setSessionState(null)
        setInitialLoaded(false)
        setMembers([])
        setVisits([])
        setTransactions([])
        setLedgerEntries([])
        setActiveShift(null)
        setClosedShifts([])
        setDeletionRequests([])
        setTrashItems({
          visits: [],
          transactions: [],
          memberVisits: [],
          ledgerEntries: [],
          items: [],
        })
      }
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [loadOperationalData])

  const refreshAll = useCallback(async () => {
    if (!profile) return
    await loadOperationalData(profile, { silent: initialLoaded })
  }, [profile, initialLoaded, loadOperationalData])

  // Real-time multi-PC sync via Supabase Realtime (500ms debounced) + window focus/visibility catch-up
  useEffect(() => {
    if (routeInfo.route !== 'admin_app' || !profile?.id) return undefined

    const scheduleSilentRefresh = () => {
      if (realtimeTimerRef.current) clearTimeout(realtimeTimerRef.current)
      realtimeTimerRef.current = setTimeout(() => {
        loadOperationalData(profile, { silent: true })
      }, 500)
    }

    const channel = supabase
      .channel('costagym-ops-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public' },
        scheduleSilentRefresh
      )
      .subscribe()

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'hidden') return
      if (Date.now() - lastSyncAtRef.current < 3000) return
      loadOperationalData(profile, { silent: true })
    }

    window.addEventListener('focus', handleVisibilityOrFocus)
    document.addEventListener('visibilitychange', handleVisibilityOrFocus)

    return () => {
      if (realtimeTimerRef.current) {
        clearTimeout(realtimeTimerRef.current)
        realtimeTimerRef.current = null
      }
      window.removeEventListener('focus', handleVisibilityOrFocus)
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus)
      supabase.removeChannel(channel)
    }
  }, [routeInfo.route, profile, loadOperationalData])

  const handleSignIn = async (username, password) => {
    const res = await authRepo.signInWithUsername(username, password)
    activeUserIdRef.current = res?.profile?.id || null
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
    activeUserIdRef.current = null
    queuedSyncRef.current = null
    await authRepo.signOut()
    setSessionState(null)
    setInitialLoaded(false)
  }

  const handleDeskQrScan = useCallback(
    async (rawInput, { force = false } = {}) => {
      if (!profile) return
      const token = extractMemberToken(rawInput)
      if (!token) return

      const now = Date.now()
      if (!force && token === lastScanRef.current.token && now - lastScanRef.current.at < 1500) {
        return
      }
      if (scanInFlightRef.current) return

      lastScanRef.current = { token, at: now }
      scanInFlightRef.current = true
      setScannerError('')

      try {
        const res = await memberRepo.recordVisit(token, { method: 'qr', force })

        if (res.status === 'not_found') {
          playScanBeep('error')
        } else if (
          res.status === 'expired' ||
          res.status === 'already_checked_in' ||
          res.memberStatus === 'expired'
        ) {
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

  const resolvedReceiptCardUrl = useMemo(() => {
    if (!receiptState?.transaction) return ''
    if (receiptState.memberCardUrl) return receiptState.memberCardUrl
    const memberId = receiptState.transaction.memberId
    if (!memberId) return ''
    const foundMember = members.find((m) => m.id === memberId)
    return foundMember?.cardToken ? getPublicMemberCardUrl(foundMember.cardToken) : ''
  }, [receiptState, members])

  if (!authReady) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center p-6">
        <p className="text-sm font-semibold text-ink-muted">{t(lang, 'loadingData')}</p>
      </div>
    )
  }

  if (!profile) {
    return <LoginPage onSignIn={handleSignIn} lang={lang} />
  }

  if (routeInfo.route === 'staff_checkin' && routeInfo.checkInToken) {
    return (
      <MemberCheckInPage
        tokenOrCode={routeInfo.checkInToken}
        lang={lang}
        onCheckedIn={refreshAll}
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

  const handlePreviewReceipt = ({
    draftTransaction,
    onConfirm,
    defaultWhatsappPhone = '',
    member = null,
  }) => {
    const previewTx = draftTransaction.createdAt
      ? draftTransaction
      : { ...draftTransaction, createdAt: new Date().toISOString() }
    const initialCardUrl = member?.cardToken ? getPublicMemberCardUrl(member.cardToken) : ''
    const requestId = crypto.randomUUID()

    setReceiptState({
      transaction: previewTx,
      defaultWhatsappPhone,
      memberCardUrl: initialCardUrl,
      onConfirm: async () => {
        const res = await onConfirm(requestId)
        const savedCardUrl = res.member?.cardToken
          ? getPublicMemberCardUrl(res.member.cardToken)
          : initialCardUrl
        setReceiptState({
          transaction: res.transaction,
          defaultWhatsappPhone: res.whatsappPhone || defaultWhatsappPhone,
          memberCardUrl: savedCardUrl,
          onConfirm: null,
        })
      },
    })
  }

  const handleOpenSavedReceipt = (tx) => {
    const linkedMember = tx.memberId ? members.find((m) => m.id === tx.memberId) : null
    setReceiptState({
      transaction: tx,
      defaultWhatsappPhone: linkedMember?.phone || '',
      memberCardUrl: linkedMember?.cardToken
        ? getPublicMemberCardUrl(linkedMember.cardToken)
        : '',
      onConfirm: null,
    })
  }

  return (
    <>
      <AppShell
        activeTab={effectiveTab}
        onSelectTab={navigateToTab}
        profile={profile}
        onSignOut={handleSignOut}
        activeShift={activeShift}
        pendingDeleteCount={isOwner ? pendingDeleteCount : 0}
        lang={lang}
        scannerConnected={scannerConnected}
        scannerBusy={scannerBusy}
        onConnectScanner={handleConnectScanner}
        onDisconnectScanner={handleDisconnectScanner}
        notificationPermission={notificationPermission}
        onEnableNotifications={handleEnableNotifications}
        scanBanner={scanBanner}
        onDismissScanBanner={() => setScanBanner(null)}
        onForceExpiredCheckIn={(token) => handleDeskQrScan(token, { force: true })}
        scannerError={scannerError}
      >
        {dataLoading && !initialLoaded ? (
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
            visits={visits}
            transactions={transactions}
            ledgerEntries={ledgerEntries}
            activeShift={activeShift}
            onNavigate={navigateToTab}
            onRefresh={refreshAll}
          />
        ) : effectiveTab === 'data' && isOwner ? (
          <DataPage
            lang={lang}
            profile={profile}
            members={members}
            visits={visits}
            transactions={transactions}
            ledgerEntries={ledgerEntries}
            closedShifts={closedShifts}
            deletionRequests={deletionRequests}
            trashItems={trashItems}
            onRefresh={refreshAll}
            onOpenSavedReceipt={handleOpenSavedReceipt}
            onRequestRenew={(member) => {
              if (!member?.id) return
              setPendingRenewMemberId(member.id)
              navigateToTab('members')
            }}
          />
        ) : effectiveTab === 'visitors' ? (
          <VisitorsPage
            lang={lang}
            profile={profile}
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
            transactions={transactions}
            onRefresh={refreshAll}
            onPreviewReceipt={handlePreviewReceipt}
            onOpenSavedReceipt={handleOpenSavedReceipt}
            pendingRenewMemberId={pendingRenewMemberId}
            onConsumePendingRenew={() => setPendingRenewMemberId(null)}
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
          waTemplate={settings?.waReceiptTemplate || ''}
          memberCardUrl={resolvedReceiptCardUrl}
          onConfirm={receiptState.onConfirm || undefined}
          onClose={() => setReceiptState(null)}
        />
      ) : null}
    </>
  )
}
