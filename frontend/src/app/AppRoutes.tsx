import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { Link, Route, Routes, useLocation } from 'react-router'
import { accountCopy } from '../features/account/accountCopy'
import type { ThemeControl } from '../features/account/Preferences'
import { useAuth } from '../features/auth/auth'
import { HomePage } from '../features/homepage/HomePage'
import { ADD_SAMPLE_ACTION, EDIT_SAMPLE_ACTION, EXPORT_SAMPLES_ACTION, SamplesBoundary } from '../features/samples/SamplesBoundary'
import { appCopy, useLocale } from '../shared/i18n/locale'
import { usePageTitle } from '../shared/ui/usePageTitle'
import { AppLayout } from './AppLayout'
import { PageBoundary } from './PageBoundary'

const SamplesPage = lazy(() => import('../features/samples/SamplesPage'))
const SampleDetailPage = lazy(() => import('../features/samples/SampleDetailPage'))
const SampleNewPage = lazy(() => import('../features/samples/SampleNewPage'))
const SampleEditPage = lazy(() => import('../features/samples/SampleEditPage'))
const AccountPage = lazy(() => import('../features/account/AccountPage'))
const ForgotPasswordPage = lazy(() => import('../features/account/ForgotPasswordPage'))
const ResetPasswordPage = lazy(() => import('../features/account/ResetPasswordPage'))
const ForcedPasswordPage = lazy(() => import('../features/account/ForcedPasswordPage'))
const UsersPage = lazy(() => import('../features/users/UsersPage'))
const AuditPage = lazy(() => import('../features/audit/AuditPage'))
const GuideRoute = lazy(() => import('./GuideRoute'))
const ApiDocsPage = lazy(() => import('../features/guide/ApiDocsPage'))
const DashboardPage = lazy(() => import('../features/dashboard/DashboardPage'))
const PublicDashboardPage = lazy(() => import('../features/dashboard/PublicDashboardPage'))
const INTERNAL_DASHBOARD_ACTION = 'dashboard:view_internal'
const samplesListAddress = /^\/samples(\/(import|export))?\/?$/i

function NotFoundPage() {
  const { locale } = useLocale()
  const t = appCopy[locale]
  usePageTitle(t.notFound)
  return (
    <section className="mx-auto max-w-6xl px-4 pt-24 pb-20">
      <div className="ws-state">
        <h1 className="ws-state-title text-2xl">{t.notFound}</h1>
        <Link to="/" className="text-brand underline">{t.home}</Link>
      </div>
    </section>
  )
}

function RouteLoading() {
  const { locale } = useLocale()
  return <output className="ws-page block text-sm text-muted">{appCopy[locale].loading}</output>
}

function Lazy({ children }: { children: ReactNode }) {
  return <Suspense fallback={<RouteLoading />}>{children}</Suspense>
}

/** Internal analytics for accounts with dashboard:view_internal; everyone else gets the public Snapshot v2 page. */
function DashboardRoute({ onOpenSignIn, sampleExportPath }: { onOpenSignIn: () => void; sampleExportPath: string | undefined }) {
  const { can, initializing, session } = useAuth()
  if (initializing) return <RouteLoading />
  return (
    <Suspense fallback={<RouteLoading />}>
      {can(INTERNAL_DASHBOARD_ACTION)
        ? <DashboardPage onOpenSignIn={onOpenSignIn} sampleExportPath={sampleExportPath} />
        : <PublicDashboardPage onOpenSignIn={session ? undefined : onOpenSignIn} />}
    </Suspense>
  )
}

function AppPages({ onOpenSignIn, theme }: { onOpenSignIn: () => void; theme: ThemeControl }) {
  const { can, session } = useAuth()
  const sampleExportPath = can(EXPORT_SAMPLES_ACTION) ? '/samples/export' : undefined
  const samplesPath = can('sample:view_list_detail') ? '/samples' : undefined
  return (
    <Routes>
      <Route index element={<HomePage dashboardPath="/dashboard" samplesPath={samplesPath} onOpenSignIn={session ? undefined : onOpenSignIn} />} />
      <Route path="dashboard" element={<DashboardRoute onOpenSignIn={onOpenSignIn} sampleExportPath={sampleExportPath} />} />
      <Route path="samples" element={<SamplesBoundary onOpenSignIn={onOpenSignIn} />}>
        {/* One page under three addresses: it stays mounted while a pop-up opens and closes over it. */}
        <Route element={<SamplesPage />}>
          <Route index element={null} />
          <Route path="import" element={null} />
          <Route path="export" element={null} />
        </Route>
        <Route path="detail" element={<SampleDetailPage />} />
      </Route>
      <Route element={<SamplesBoundary action={ADD_SAMPLE_ACTION} onOpenSignIn={onOpenSignIn} />}>
        <Route path="samples/new" element={<SampleNewPage />} />
      </Route>
      <Route element={<SamplesBoundary action={EDIT_SAMPLE_ACTION} onOpenSignIn={onOpenSignIn} />}>
        <Route path="samples/edit" element={<SampleEditPage />} />
      </Route>
      <Route path="account" element={<Lazy><AccountPage onOpenSignIn={onOpenSignIn} theme={theme} /></Lazy>} />
      <Route path="forgot-password" element={<Lazy><ForgotPasswordPage /></Lazy>} />
      <Route path="reset-password" element={<Lazy><ResetPasswordPage onOpenSignIn={onOpenSignIn} /></Lazy>} />
      <Route path="users" element={<Lazy><UsersPage onOpenSignIn={onOpenSignIn} /></Lazy>} />
      <Route path="audit" element={<Lazy><AuditPage onOpenSignIn={onOpenSignIn} /></Lazy>} />
      <Route path="guide" element={<Lazy><GuideRoute /></Lazy>} />
      <Route path="guide/api" element={<Lazy><ApiDocsPage onOpenSignIn={onOpenSignIn} /></Lazy>} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}

const resetPages: ReadonlySet<string> = new Set(['/forgot-password', '/reset-password'])

/** Remembers that the forced password step just succeeded, until the user moves on. */
function usePasswordStepDone() {
  const { key } = useLocation()
  const [doneAt, setDoneAt] = useState<string | null>(null)
  if (doneAt !== null && doneAt !== key) setDoneAt(null)
  return { done: doneAt === key, finish: () => setDoneAt(key), dismiss: () => setDoneAt(null) }
}

export function AppRoutes() {
  const { session } = useAuth()
  const { locale } = useLocale()
  const { pathname, search, hash } = useLocation()
  const step = usePasswordStepDone()
  // A session still on a temporary password gets one screen on every route until it sets its own. A link from an
  // email is another way to do that, so its pages stay open.
  const temporary = session?.user.must_change_password ? session : null
  const forced = resetPages.has(pathname) ? null : temporary
  const home = pathname === '/'
  const done = step.done && session !== null && temporary === null
  // Each of these moves focus to the main content when it changes; Home alone does not on a plain visit,
  // and a guide address with an anchor gives focus to the named part instead.
  const anchored = (pathname === '/guide' || (pathname === '/guide/api' && session !== null)) && hash.length > 1
  // Opening or closing a pop-up of the samples list is not a move to another page: the dialog handles focus itself.
  const page = samplesListAddress.test(pathname) ? '/samples' : pathname
  let focusKey = home || anchored ? undefined : page
  if (done) focusKey = 'password-changed'
  if (forced) focusKey = 'password-change'

  useEffect(() => {
    if (home && hash.length > 1) {
      document.getElementById(hash.slice(1))?.scrollIntoView()
    }
  }, [home, hash])

  return (
    <AppLayout
      variant={home && !forced ? 'editorial' : 'workspace'}
      homeSectionPrefix={home ? '' : '/'}
      focusKey={focusKey}
      locked={temporary !== null}
      notice={done ? { text: accountCopy[locale].passwordChanged, onDismiss: step.dismiss } : null}
    >
      {(onOpenSignIn, theme) => (
        <PageBoundary resetKey={`${pathname}${search}`} showHomeLink={!temporary && !home}>
          {forced
            ? <Lazy><ForcedPasswordPage session={forced} theme={theme} onOpenSignIn={onOpenSignIn} onDone={step.finish} /></Lazy>
            : <AppPages onOpenSignIn={onOpenSignIn} theme={theme} />}
        </PageBoundary>
      )}
    </AppLayout>
  )
}
