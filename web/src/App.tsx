import HeaderPlaceholder from './components/Header/HeaderPlaceholder'
import { Suspense, useEffect, useRef } from 'react'
import {
  matchPath,
  Navigate,
  Route,
  Routes,
  useLocation,
  useParams,
  useSearchParams,
} from 'react-router-dom'
import { trackEvent } from './analytics/ga'
import { captureGuideOrigin } from './analytics/guideOrigin'
import { captureEntryOrigin, captureInviteEntry } from './analytics/signupOrigin'
import { useGaPageView } from './analytics/useGaPageView'
import { RouteErrorBoundary } from './components/ErrorBoundary'
import HomologBanner from './components/HomologBanner'
import type { CompleteOneTap } from './components/PublicEntry/GoogleOneTap'
import { lazyWithReload } from './lib/chunkRecovery'
import { INVITE_PATH_PREFIX } from './lib/invite'
import { loggedInLoginTarget, pageLoadedFromHistory } from './lib/loginRedirect'
import { forgetVisitShapesOnExpiry, hasKnownSession } from './lib/knownSession'
import { authRouteKind, loadDashboardPage, loadGroupDetailPage } from './lib/routeChunks'
import { useSessionCheck, type AuthStatus } from './hooks/useSessionCheck'
import { useSessionEnd } from './hooks/useSessionEnd'
import LandingPage from './pages/LandingPage'
import type { User } from './types'

const DashboardRouteSkeleton = lazyWithReload(() => import('./components/DashboardRouteSkeleton'))
const GroupRouteSkeleton = lazyWithReload(() => import('./components/GroupRouteSkeleton'))
const LoginPage = lazyWithReload(() => import('./pages/LoginPage'))
const InvitePage = lazyWithReload(() => import('./pages/InvitePage'))
const GroupJoinPage = lazyWithReload(() => import('./pages/GroupJoinPage/GroupJoinPage'))
const DashboardPage = lazyWithReload(loadDashboardPage)
const GroupDetailPage = lazyWithReload(loadGroupDetailPage)
const SharedSimulationPage = lazyWithReload(() => import('./pages/SharedSimulationPage'))
const SettingsPage = lazyWithReload(() => import('./pages/SettingsPage'))
const AdminMetricsPage = lazyWithReload(() => import('./pages/AdminMetricsPage'))
const AdminRadarPage = lazyWithReload(() => import('./pages/AdminRadarPage'))
const AuthUnavailable = lazyWithReload(() => import('./components/AuthUnavailable'))

function InviteRedirect() {
  const { code = '' } = useParams()
  const search = code ? `?${new URLSearchParams({ convite: code })}` : ''
  return <Navigate to={`/${search}`} replace />
}

function VisitorHome({
  authResolved,
  completeSignIn,
}: {
  authResolved: boolean
  completeSignIn?: CompleteOneTap
}) {
  const [searchParams] = useSearchParams()
  const convite = searchParams.get('convite')
  if (authResolved && convite) {
    return <Navigate to={`${INVITE_PATH_PREFIX}${encodeURIComponent(convite)}`} replace />
  }
  return (
    <LandingPage
      emailConflict={authResolved && searchParams.get('auth_error') === 'email_conflict'}
      completeSignIn={completeSignIn}
    />
  )
}

function VisitorRoutes({
  status,
  paintLandingEarly,
  completeOneTap,
  completePasskey,
}: {
  status: AuthStatus
  paintLandingEarly: boolean
  completeOneTap?: CompleteOneTap
  completePasskey: CompleteOneTap
}) {
  return (
    <Suspense fallback={null}>
      <Routes>
        <Route
          path="/"
          element={
            <VisitorHome authResolved={status !== 'loading'} completeSignIn={completeOneTap} />
          }
        />
        <Route path="/convite/:code" element={<InvitePage completeOneTap={completeOneTap} />} />
        <Route
          path="/grupo/:publicId"
          element={<GroupJoinPage completeOneTap={completeOneTap} />}
        />
        <Route
          path="/simulacao/:competitionId"
          element={<SharedSimulationPage completeOneTap={completeOneTap} />}
        />
        <Route
          path="/entrar"
          element={
            paintLandingEarly ? null : (
              <LoginPage completeOneTap={completeOneTap} completePasskey={completePasskey} />
            )
          }
        />
        <Route
          path="*"
          element={paintLandingEarly ? null : <LoginPage completePasskey={completePasskey} />}
        />
      </Routes>
    </Suspense>
  )
}

function AuthenticatedRoutes({
  user,
  onLogout,
  onLogoutAll,
}: {
  user: User
  onLogout: () => void
  onLogoutAll: () => void
}) {
  const location = useLocation()
  const fallback = authRouteKind(location.pathname) !== null ? <AuthRouteSkeleton /> : null
  return (
    <Suspense fallback={fallback}>
      <Routes>
        <Route path="/" element={<DashboardPage user={user} onLogout={onLogout} />} />
        <Route path="/convite/:code" element={<InviteRedirect />} />
        <Route path="/grupo/:publicId" element={<GroupJoinPage user={user} />} />
        <Route
          path="/grupos/:groupId"
          element={<GroupDetailPage user={user} onLogout={onLogout} />}
        />
        <Route
          path="/configuracoes"
          element={<SettingsPage user={user} onLogout={onLogout} onLogoutAll={onLogoutAll} />}
        />
        <Route path="/simulacao/:competitionId" element={<SharedSimulationPage signedIn />} />
        <Route path="/admin/metricas" element={<AdminMetricsPage />} />
        <Route path="/admin/oportunidades" element={<AdminRadarPage />} />
        <Route
          path="/entrar"
          element={
            <Navigate
              to={loggedInLoginTarget(
                location.search,
                location.key === 'default' && pageLoadedFromHistory(),
              )}
              replace
            />
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  )
}

forgetVisitShapesOnExpiry()

const HOMOLOG_BUILD = import.meta.env.VITE_HOMOLOG === '1'

/**
 * Root application component.
 *
 * Resolves authentication state on mount by calling GET /auth/me.
 * Renders the appropriate page based on the result. Uma página que quebra no
 * render mostra a tela de erro da rota em vez de deixar a tela em branco.
 *
 * A faixa de homologação lê `import.meta.env` direto, e não via `config`, para o
 * Vite trocar por constante e o minificador tirar a faixa do bundle da produção.
 *
 * `landingPrerenderizada` é verdadeiro quando a landing já está pintada na tela
 * pelo HTML gerado no build e o React está apenas hidratando (ver `main.tsx` e
 * `scripts/prerender.mjs`). Nesse caso o primeiro render PRECISA ser a landing,
 * senão a hidratação diverge do HTML e o React remonta a página inteira.
 */
export default function App({
  landingPrerenderizada = false,
}: {
  landingPrerenderizada?: boolean
}) {
  return (
    <>
      {HOMOLOG_BUILD && <HomologBanner />}
      <RouteErrorBoundary>
        <AppRoutes landingPrerenderizada={landingPrerenderizada} />
      </RouteErrorBoundary>
    </>
  )
}

function usePrefetchAuthRoute(pathname: string) {
  useEffect(() => {
    if (!hasKnownSession()) return
    const kind = authRouteKind(pathname)
    const load =
      kind === 'grupo' ? loadGroupDetailPage : kind === 'painel' ? loadDashboardPage : null
    // A falha é do lazyWithReload, que baixa de novo e recupera quando a tela monta.
    load?.().catch(() => undefined)
  }, [pathname])
}

function AppRoutes({ landingPrerenderizada }: { landingPrerenderizada: boolean }) {
  const location = useLocation()
  const session = useSessionCheck()
  const { handleLogout, handleLoggedOutEverywhere } = useSessionEnd({
    bumpSession: session.bumpSession,
    setUser: session.setUser,
    setStatus: session.setStatus,
  })
  useGaPageView()
  usePrefetchAuthRoute(location.pathname)
  const capturedLocation = useRef<string | null>(null)

  useEffect(() => {
    if (capturedLocation.current === location.key) return
    capturedLocation.current = location.key
    const origem = captureGuideOrigin(location.search)
    if (location.pathname === '/entrar' && origem) trackEvent('entrar_origem', { origem })
    captureInviteEntry(location.pathname, location.search)
  }, [location.key, location.pathname, location.search])

  useEffect(() => captureEntryOrigin(), [])

  const sessionKnown = hasKnownSession()
  const loading = session.status === 'loading'
  const paintLandingEarly = loading && landingPrerenderizada && !sessionKnown
  const inviteOrJoin =
    matchPath('/convite/:code', location.pathname) !== null ||
    matchPath('/grupo/:publicId', location.pathname) !== null
  const paintInviteEarly = loading && inviteOrJoin
  const paintAuthSkeleton = loading && sessionKnown && authRouteKind(location.pathname) !== null
  const publicRoute = location.pathname === '/' || inviteOrJoin

  if (loading && !paintLandingEarly && !paintInviteEarly && !paintAuthSkeleton) return null

  if (session.status === 'unavailable' && (!publicRoute || sessionKnown)) {
    return (
      <Suspense fallback={null}>
        <AuthUnavailable onRetry={session.retrySession} retrying={session.retrying} />
      </Suspense>
    )
  }

  if (paintAuthSkeleton) return <AuthRouteSkeleton />

  if (session.user && session.status === 'authenticated') {
    return (
      <AuthenticatedRoutes
        user={session.user}
        onLogout={handleLogout}
        onLogoutAll={handleLoggedOutEverywhere}
      />
    )
  }

  return (
    <VisitorRoutes
      status={session.status}
      paintLandingEarly={paintLandingEarly}
      completeOneTap={session.visitorOneTap}
      completePasskey={session.completeOneTap}
    />
  )
}

function AuthBarPreview() {
  const { pathname } = useLocation()
  if (authRouteKind(pathname) !== 'grupo') return <HeaderPlaceholder />
  return (
    <header
      aria-busy="true"
      aria-label="Grupo"
      style={{
        background: 'var(--color-bar)',
        padding:
          'env(safe-area-inset-top, 0px) max(var(--space-2), env(safe-area-inset-right)) 0 max(var(--space-2), env(safe-area-inset-left))',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          minHeight: 60,
          maxWidth: 1152,
          margin: '0 auto',
          paddingLeft: 6,
        }}
      >
        <img src="/Icon.svg" alt="Palpitaê" width="32" height="32" />
      </div>
    </header>
  )
}

function AuthRouteSkeleton() {
  const { pathname } = useLocation()
  const Skeleton = authRouteKind(pathname) === 'grupo' ? GroupRouteSkeleton : DashboardRouteSkeleton
  return (
    <Suspense fallback={<AuthBarPreview />}>
      <Skeleton />
    </Suspense>
  )
}
