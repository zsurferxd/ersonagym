import { useEffect, useState } from 'react'
import {
  Clock,
  CreditCard,
  Footprints,
  LayoutDashboard,
  Menu,
  RotateCcw,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react'
import { t } from '../utils/i18n'

const NAV_ITEMS = [
  { id: 'dashboard', labelKey: 'navDashboard', icon: LayoutDashboard, ownerOnly: true },
  { id: 'visitors', labelKey: 'navVisitors', icon: Footprints, ownerOnly: false },
  { id: 'members', labelKey: 'navMembers', icon: Users, ownerOnly: false },
  { id: 'pos', labelKey: 'navPos', icon: CreditCard, ownerOnly: false },
  { id: 'shift', labelKey: 'navShift', icon: Clock, ownerOnly: false },
]

export default function AppShell({
  activeTab,
  onSelectTab,
  demoRole,
  onChangeRole,
  lang,
  onChangeLang,
  onRequestReset,
  activeShift,
  children,
}) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [demoPanelOpen, setDemoPanelOpen] = useState(false)

  const visibleNav = NAV_ITEMS.filter((item) => demoRole === 'owner' || !item.ownerOnly)
  const currentItem = visibleNav.find((n) => n.id === activeTab) || visibleNav[0]

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'd') {
        e.preventDefault()
        setDemoPanelOpen((prev) => !prev)
      } else if (e.key === 'Escape' && demoPanelOpen) {
        setDemoPanelOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [demoPanelOpen])

  const handleSelect = (id) => {
    onSelectTab(id)
    setMobileMenuOpen(false)
  }

  return (
    <div className="min-h-screen bg-[#FBFBFA] text-[#121512] lg:flex">
      {/* Desktop Obsidian Sidebar */}
      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-60 lg:shrink-0 lg:flex-col lg:overflow-y-auto lg:bg-[#121512] lg:text-white">
        <div className="flex h-16 items-center gap-3 border-b border-white/10 px-5">
          <img src="/logo.svg" alt="Logo Ersona Gym" className="h-8 w-8 shrink-0" />
          <p className="truncate text-base font-bold tracking-tight text-white">
            Ersona Gym
          </p>
        </div>

        <nav aria-label="Menu utama" className="flex-1 space-y-1 px-3 pt-4">
          {visibleNav.map((item) => {
            const Icon = item.icon
            const isActive = item.id === activeTab
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-[#A84805] text-white'
                    : 'text-zinc-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{t(lang, item.labelKey)}</span>
              </button>
            )
          })}
        </nav>

        <div className="border-t border-white/10 p-3">
          <button
            type="button"
            onClick={() => setDemoPanelOpen(true)}
            title="Live Demo"
            className="flex min-h-[44px] w-full items-center justify-between rounded-lg px-3 text-left text-xs font-medium text-zinc-300 transition-colors hover:bg-white/5 hover:text-white"
          >
            <span className="flex items-center gap-2 truncate">
              <span className="h-2 w-2 rounded-full bg-[#D06512]" aria-hidden="true" />
              <span>Live Demo</span>
            </span>
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
          </button>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigasi seluler"
        >
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-[#121512] text-white">
            <div className="flex h-16 items-center justify-between border-b border-white/10 px-4">
              <div className="flex items-center gap-2.5">
                <img src="/logo.svg" alt="Logo Ersona Gym" className="h-8 w-8" />
                <span className="text-base font-bold text-white">Ersona Gym</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label={t(lang, 'close')}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-zinc-300 hover:bg-white/10"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {visibleNav.map((item) => {
                const Icon = item.icon
                const isActive = item.id === activeTab
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelect(item.id)}
                    className={`flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-medium ${
                      isActive
                        ? 'bg-[#A84805] text-white'
                        : 'text-zinc-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t(lang, item.labelKey)}</span>
                  </button>
                )
              })}
            </nav>
            <div className="border-t border-white/10 p-3">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false)
                  setDemoPanelOpen(true)
                }}
                className="flex min-h-[44px] w-full items-center justify-between rounded-lg px-3 text-xs font-medium text-zinc-300 hover:bg-white/5 hover:text-white"
              >
                <span className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-[#D06512]" aria-hidden="true" />
                  <span>Live Demo</span>
                </span>
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-[#E4E4E7] bg-white">
          <div className="flex min-h-[60px] items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-expanded={mobileMenuOpen}
                aria-label={t(lang, 'menu')}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#E4E4E7] bg-white px-3 text-sm font-semibold text-[#121512] hover:bg-[#F4F4F5] lg:hidden"
              >
                <Menu className="h-4 w-4" aria-hidden="true" />
                <span>{t(lang, 'menu')}</span>
              </button>
              <h1 className="text-base font-bold tracking-tight text-[#121512] sm:text-lg">
                {t(lang, currentItem?.labelKey)}
              </h1>
            </div>

            <div className="flex items-center gap-2.5">
              {activeShift ? (
                <div className="hidden items-center gap-2 rounded-lg border border-[#E4E4E7] bg-[#FBFBFA] px-3 py-1.5 text-xs text-[#52525B] sm:flex">
                  <span className="h-2 w-2 rounded-full bg-[#15803D]" aria-hidden="true" />
                  <span className="font-medium text-[#121512]">{activeShift.shiftLabel}</span>
                  <span className="tabular-nums">({activeShift.timeRange})</span>
                </div>
              ) : (
                <div className="hidden items-center gap-2 rounded-lg border border-[#F3D9C4] bg-[#FFF7ED] px-3 py-1.5 text-xs font-medium text-[#A84805] sm:flex">
                  <span className="h-2 w-2 rounded-full bg-[#D06512]" aria-hidden="true" />
                  <span>{t(lang, 'shiftNotOpen')}</span>
                </div>
              )}

              {/* Language Switcher EN / ID */}
              <div
                className="inline-flex items-center rounded-lg border border-[#E4E4E7] bg-[#F4F4F5] p-0.5"
                role="group"
                aria-label="Bahasa / Language"
              >
                <button
                  type="button"
                  onClick={() => onChangeLang('id')}
                  aria-pressed={lang === 'id'}
                  className={`min-h-[44px] rounded-md px-3 text-xs font-semibold transition-colors ${
                    lang === 'id'
                      ? 'bg-[#121512] text-white'
                      : 'text-[#52525B] hover:text-[#121512]'
                  }`}
                >
                  ID
                </button>
                <button
                  type="button"
                  onClick={() => onChangeLang('en')}
                  aria-pressed={lang === 'en'}
                  className={`min-h-[44px] rounded-md px-3 text-xs font-semibold transition-colors ${
                    lang === 'en'
                      ? 'bg-[#121512] text-white'
                      : 'text-[#52525B] hover:text-[#121512]'
                  }`}
                >
                  EN
                </button>
              </div>
            </div>
          </div>
        </header>

        <main className="min-w-0 flex-1 p-4 pb-24 sm:p-6 lg:pb-6">
          <div className="mx-auto max-w-6xl">{children}</div>
        </main>

        {/* Mobile Bottom Navigation */}
        <nav
          aria-label="Navigasi bawah seluler"
          className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E4E4E7] bg-white pb-[env(safe-area-inset-bottom)] lg:hidden"
        >
          <div className="flex items-stretch justify-around">
            {visibleNav.map((item) => {
              const Icon = item.icon
              const isActive = item.id === activeTab
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelect(item.id)}
                  className={`flex min-h-[56px] flex-1 flex-col items-center justify-center gap-1 px-1 text-[11px] font-semibold transition-colors ${
                    isActive
                      ? 'text-[#A84805]'
                      : 'text-[#52525B] hover:text-[#121512]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t(lang, item.labelKey)}</span>
                </button>
              )
            })}
          </div>
        </nav>
      </div>

      {/* Hidden Demo Controls Modal */}
      {demoPanelOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="demo-panel-title"
          onClick={() => setDemoPanelOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-xl border border-[#E4E4E7] bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 id="demo-panel-title" className="text-base font-bold text-[#121512]">
                {t(lang, 'demoSettings')}
              </h2>
              <button
                type="button"
                onClick={() => setDemoPanelOpen(false)}
                aria-label={t(lang, 'close')}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#52525B] hover:bg-[#F4F4F5]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div>
                <p className="mb-2 text-xs font-medium text-[#52525B]">
                  {t(lang, 'accessMode')}
                </p>
                <div className="grid grid-cols-2 gap-2 rounded-lg border border-[#E4E4E7] bg-[#F4F4F5] p-1">
                  <button
                    type="button"
                    onClick={() => {
                      onChangeRole('owner')
                      setDemoPanelOpen(false)
                    }}
                    className={`min-h-[44px] rounded-md text-xs font-semibold transition-colors ${
                      demoRole === 'owner'
                        ? 'bg-[#A84805] text-white'
                        : 'text-[#52525B] hover:text-[#121512]'
                    }`}
                  >
                    Owner
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onChangeRole('kasir')
                      setDemoPanelOpen(false)
                    }}
                    className={`min-h-[44px] rounded-md text-xs font-semibold transition-colors ${
                      demoRole === 'kasir'
                        ? 'bg-[#A84805] text-white'
                        : 'text-[#52525B] hover:text-[#121512]'
                    }`}
                  >
                    Kasir
                  </button>
                </div>
              </div>

              <div className="border-t border-[#E4E4E7] pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setDemoPanelOpen(false)
                    onRequestReset()
                  }}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-[#E4E4E7] bg-white px-4 text-xs font-semibold text-[#121512] hover:bg-[#F4F4F5]"
                >
                  <RotateCcw className="h-4 w-4 text-[#A84805]" aria-hidden="true" />
                  {t(lang, 'resetDemo')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
