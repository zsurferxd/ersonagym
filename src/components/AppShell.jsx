import { useState } from 'react'
import { hasStaffPermission } from '../repositories/authRepo'
import { formatDateTime } from '../utils/formatters'
import { t } from '../utils/i18n'
import { isWebSerialSupported } from '../utils/scannerService'

function NavIcon({ tab }) {
  const cls = 'h-4 w-4 shrink-0'
  if (tab === 'dashboard') {
    return (
      <svg className={cls} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75">
        <rect x="3" y="3" width="6" height="6" rx="1" />
        <rect x="11" y="3" width="6" height="4" rx="1" />
        <rect x="3" y="11" width="6" height="6" rx="1" />
        <rect x="11" y="9" width="6" height="8" rx="1" />
      </svg>
    )
  }
  if (tab === 'data') {
    return (
      <svg className={cls} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75">
        <ellipse cx="10" cy="5" rx="6.5" ry="2.2" />
        <path d="M3.5 5v5c0 1.2 2.9 2.2 6.5 2.2s6.5-1 6.5-2.2V5" />
        <path d="M3.5 10v5c0 1.2 2.9 2.2 6.5 2.2s6.5-1 6.5-2.2v-5" />
      </svg>
    )
  }
  if (tab === 'visitors') {
    return (
      <svg className={cls} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75">
        <circle cx="8" cy="6.5" r="3" />
        <path d="M2.5 16.5c0-2.6 2.5-4.5 5.5-4.5s5.5 1.9 5.5 4.5" />
        <path d="M14.5 7v5M12 9.5h5" />
      </svg>
    )
  }
  if (tab === 'members') {
    return (
      <svg className={cls} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75">
        <rect x="2.5" y="4" width="15" height="12" rx="1.5" />
        <circle cx="7" cy="9.5" r="1.7" />
        <path d="M4.8 13.5c.4-1.2 1.3-1.8 2.2-1.8s1.8.6 2.2 1.8" />
        <path d="M11.5 8.5h4M11.5 11.5h3" />
      </svg>
    )
  }
  if (tab === 'pos') {
    return (
      <svg className={cls} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75">
        <rect x="3" y="4" width="14" height="12" rx="1.5" />
        <path d="M3 8.5h14M6.5 12h3M12 12h2" />
      </svg>
    )
  }
  return (
    <svg className={cls} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75">
      <circle cx="10" cy="10" r="7" />
      <path d="M10 6v4l2.5 2" />
    </svg>
  )
}

export function AppShell({
  activeTab,
  onSelectTab,
  profile,
  onSignOut,
  activeShift,
  pendingDeleteCount = 0,
  lang = 'id',
  scannerConnected,
  scannerBusy,
  onConnectScanner,
  onDisconnectScanner,
  notificationPermission,
  onEnableNotifications,
  scanBanner,
  onDismissScanBanner,
  onForceExpiredCheckIn,
  scannerError,
  children,
}) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  const canDashboard = hasStaffPermission(profile, 'dashboard')
  const isOwner = profile?.role === 'owner'
  const navItems = [
    ...(canDashboard ? [{ id: 'dashboard', label: t(lang, 'navDashboard') }] : []),
    { id: 'visitors', label: t(lang, 'navVisitors') },
    { id: 'members', label: t(lang, 'navMembers') },
    { id: 'pos', label: t(lang, 'navPos') },
    { id: 'shift', label: t(lang, 'navShift') },
    ...(isOwner
      ? [
          {
            id: 'data',
            label: 'Data',
            badge: pendingDeleteCount > 0 ? pendingDeleteCount : 0,
          },
        ]
      : []),
  ]

  const currentTabTitle =
    navItems.find((n) => n.id === activeTab)?.label ||
    (activeTab === 'dashboard' ? t(lang, 'navDashboard') : 'Costa Gym')

  const serialSupported = isWebSerialSupported()
  const roleLabel = isOwner ? t(lang, 'owner') : t(lang, 'kasir')

  const handleSelectNav = (tabId) => {
    onSelectTab(tabId)
    setMobileMenuOpen(false)
  }

  return (
    <div className="min-h-screen bg-canvas flex flex-col lg:flex-row">
      {/* Desktop Abyssal Rail */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-abyssal text-white border-r border-abyssal-soft">
        <div className="px-5 py-5 border-b border-abyssal-soft">
          <div className="flex items-center justify-between gap-2">
            <span className="text-base font-extrabold tracking-[0.18em] uppercase text-white">
              COSTA GYM
            </span>
            <span className="rounded bg-abyssal-soft px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-200 border border-white/10">
              OPS
            </span>
          </div>
          <p className="mt-1.5 text-xs text-slate-300 truncate">
            {profile?.fullName} ({roleLabel})
          </p>
        </div>

        <nav aria-label="Menu utama" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const isActive = activeTab === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectNav(item.id)}
                className={`w-full min-h-[42px] rounded-md px-3.5 text-left text-sm font-semibold transition-colors flex items-center justify-between gap-2 ${
                  isActive
                    ? 'bg-brand-primary text-white'
                    : 'text-slate-200 hover:bg-abyssal-soft hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3">
                  <NavIcon tab={item.id} />
                  <span>{item.label}</span>
                </span>
                {item.badge > 0 ? (
                  <span className="rounded-full bg-amber-400 px-2 py-0.5 font-mono text-[10px] font-bold text-abyssal">
                    {item.badge}
                  </span>
                ) : null}
              </button>
            )
          })}
        </nav>

        <div className="border-t border-abyssal-soft p-4 space-y-3">
          <div className="rounded-md bg-abyssal-soft px-3 py-2.5 border border-white/10">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
              {t(lang, 'cashierShift')}
            </p>
            <p className="mt-0.5 text-xs font-semibold text-white truncate">
              {activeShift
                ? `${activeShift.shiftLabel} (${activeShift.timeRange})`
                : t(lang, 'shiftNotOpen')}
            </p>
          </div>

          <button
            type="button"
            onClick={onSignOut}
            className="w-full min-h-[38px] rounded border border-white/15 bg-abyssal-soft px-3 text-xs font-semibold text-slate-200 hover:bg-red-950/60 hover:text-white"
          >
            {t(lang, 'signOut')} (@{profile?.username})
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-64">
        {/* Mobile Header */}
        <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between bg-abyssal px-4 py-3 text-white border-b border-abyssal-soft">
          <div>
            <p className="text-sm font-extrabold tracking-[0.16em] uppercase">COSTA GYM</p>
            <p className="text-[11px] text-slate-300">
              @{profile?.username} ({roleLabel})
            </p>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-expanded={mobileMenuOpen}
            aria-label={t(lang, 'menu')}
            className="min-h-[38px] rounded border border-white/15 bg-abyssal-soft px-3 text-xs font-semibold text-white"
          >
            {mobileMenuOpen ? t(lang, 'close') : t(lang, 'menu')}
          </button>
        </header>

        {mobileMenuOpen ? (
          <div className="lg:hidden bg-abyssal border-b border-abyssal-soft px-4 py-3 space-y-1.5">
            {navItems.map((item) => {
              const isActive = activeTab === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectNav(item.id)}
                  className={`w-full min-h-[44px] rounded-md px-3.5 text-left text-sm font-semibold flex items-center justify-between gap-2 ${
                    isActive ? 'bg-brand-primary text-white' : 'text-slate-200 hover:bg-abyssal-soft'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <NavIcon tab={item.id} />
                    <span>{item.label}</span>
                  </span>
                  {item.badge > 0 ? (
                    <span className="rounded-full bg-amber-400 px-2 py-0.5 font-mono text-[10px] font-bold text-abyssal">
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              )
            })}
            <button
              type="button"
              onClick={onSignOut}
              className="w-full min-h-[44px] rounded-md border border-white/15 bg-abyssal-soft px-3.5 text-left text-sm font-semibold text-slate-200 mt-2"
            >
              {t(lang, 'signOut')} (@{profile?.username})
            </button>
          </div>
        ) : null}

        {/* Top Operational Bar + Scanner Controls */}
        <div className="border-b border-border-subtle bg-surface px-4 sm:px-6 lg:px-8 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-xl font-bold tracking-tight text-abyssal">{currentTabTitle}</h1>

            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded border border-border-subtle bg-canvas px-2.5 py-1.5 font-mono text-[11px] font-semibold text-ink-muted">
                {t(lang, 'scannerHidReady')}
              </span>

              {serialSupported ? (
                <button
                  type="button"
                  disabled={scannerBusy}
                  onClick={scannerConnected ? onDisconnectScanner : onConnectScanner}
                  className={`min-h-[38px] rounded-md px-3 text-xs font-semibold transition-colors ${
                    scannerConnected
                      ? 'border border-emerald-200 bg-[#F0FDF4] text-[#15803D] hover:bg-emerald-100'
                      : 'bg-brand-primary text-white hover:bg-brand-primary-hover'
                  } disabled:opacity-60`}
                >
                  {scannerConnected ? t(lang, 'scannerConnected') : t(lang, 'connectScannerCom')}
                </button>
              ) : null}

              {notificationPermission !== 'unsupported' ? (
                <button
                  type="button"
                  onClick={onEnableNotifications}
                  className={`min-h-[38px] rounded-md border px-3 text-xs font-semibold transition-colors ${
                    notificationPermission === 'granted'
                      ? 'border-border-subtle bg-canvas text-ink-muted'
                      : 'border-border-subtle bg-surface text-abyssal hover:bg-surface-muted'
                  }`}
                >
                  {notificationPermission === 'granted'
                    ? t(lang, 'notificationsActive')
                    : t(lang, 'enableNotifications')}
                </button>
              ) : null}
            </div>
          </div>

          {scannerError ? (
            <p className="mt-2 rounded border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-signal-danger">
              {scannerError}
            </p>
          ) : null}
        </div>

        {/* Live QR Check-In Toast Banner */}
        {scanBanner ? (
          <div className="px-4 sm:px-6 lg:px-8 pt-4">
            <div
              role="status"
              className={`scan-banner-enter rounded-lg border bg-surface p-4 shadow-sm flex flex-wrap items-center justify-between gap-4 ${
                scanBanner.status === 'not_found'
                  ? 'border-red-300 bg-red-50'
                  : scanBanner.memberStatus === 'expired'
                    ? 'border-amber-300 bg-[#FEF3C7]'
                    : 'border-brand-border bg-brand-tint'
              }`}
            >
              {scanBanner.status === 'not_found' || !scanBanner.member ? (
                <div>
                  <p className="text-sm font-bold text-signal-danger">
                    {t(lang, 'memberNotFound')}
                  </p>
                  <p className="font-mono text-xs text-ink-muted mt-0.5">
                    Payload: {scanBanner.rawInput}
                  </p>
                </div>
              ) : (
                <div className="flex items-center gap-3.5 min-w-0">
                  {scanBanner.member.photoUrl ? (
                    <img
                      src={scanBanner.member.photoUrl}
                      alt={scanBanner.member.name}
                      width={48}
                      height={48}
                      className="h-12 w-12 shrink-0 rounded-md object-cover border border-border-subtle bg-white"
                    />
                  ) : (
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md border border-border-subtle bg-white font-mono text-sm font-bold text-abyssal">
                      {scanBanner.member.name?.slice(0, 2).toUpperCase()}
                    </div>
                  )}

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-abyssal">
                        {scanBanner.member.memberCode}
                      </span>
                      <span
                        className={`rounded px-2 py-0.5 text-[11px] font-bold ${
                          scanBanner.memberStatus === 'expired'
                            ? 'bg-red-100 text-[#B91C1C]'
                            : scanBanner.memberStatus === 'hampir_habis'
                              ? 'bg-amber-200 text-[#92400E]'
                              : 'bg-[#F0FDF4] text-[#15803D]'
                        }`}
                      >
                        {scanBanner.memberStatus === 'expired'
                          ? t(lang, 'expired')
                          : scanBanner.memberStatus === 'hampir_habis'
                            ? t(lang, 'expiringSoon')
                            : t(lang, 'active')}
                      </span>
                      <span className="font-mono text-xs font-semibold text-abyssal tabular-nums">
                        Total: {scanBanner.totalVisits ?? 0}x
                      </span>
                    </div>
                    <p className="text-sm font-bold text-abyssal truncate mt-0.5">
                      {scanBanner.member.name}
                    </p>
                    <p className="text-xs text-ink-muted">
                      {scanBanner.status === 'expired'
                        ? 'Membership sudah berakhir (belum dicatat)'
                        : scanBanner.status === 'already_checked_in'
                          ? t(lang, 'alreadyCheckedInRecently')
                          : t(lang, 'checkInRecorded')}
                      {scanBanner.scannedAt ? ` (${formatDateTime(scanBanner.scannedAt)})` : ''}
                    </p>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                {scanBanner.status === 'expired' && scanBanner.member ? (
                  <button
                    type="button"
                    onClick={() =>
                      onForceExpiredCheckIn?.(
                        scanBanner.rawInput ||
                          scanBanner.member.cardToken ||
                          scanBanner.member.memberCode
                      )
                    }
                    className="min-h-[36px] rounded bg-brand-primary px-3 text-xs font-semibold text-white hover:bg-brand-primary-hover"
                  >
                    {t(lang, 'recordVisitAnyway')}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={onDismissScanBanner}
                  aria-label={t(lang, 'close')}
                  className="min-h-[36px] rounded border border-border-subtle bg-white px-3 text-xs font-semibold text-abyssal hover:bg-surface-muted"
                >
                  {t(lang, 'close')}
                </button>
              </div>
            </div>
          </div>
        ) : null}

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1600px] w-full">
          {children}
        </main>
      </div>
    </div>
  )
}
