import { Suspense, lazy } from 'react'
import { PublicMemberCardPage } from './pages/PublicMemberCardPage'
import { PublicMinimalPage } from './pages/PublicMinimalPage'
import { resolveAppRoute } from './utils/domainRouter'

const OperationalApp = lazy(() => import('./OperationalApp'))

export default function App() {
  const initialRoute = resolveAppRoute()

  if (initialRoute.route === 'public_home') {
    return <PublicMinimalPage />
  }

  if (initialRoute.route === 'public_member_card' && initialRoute.cardToken) {
    return <PublicMemberCardPage cardToken={initialRoute.cardToken} />
  }

  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-canvas flex items-center justify-center p-6">
          <p className="text-sm font-semibold text-ink-muted">Memuat sistem Costa Gym...</p>
        </div>
      }
    >
      <OperationalApp />
    </Suspense>
  )
}
