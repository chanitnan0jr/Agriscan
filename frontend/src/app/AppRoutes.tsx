import { lazy, Suspense, useEffect } from 'react'
import { Link, Route, Routes, useLocation } from 'react-router'
import { useAuth } from '../features/auth/auth'
import { HomePage } from '../features/homepage/HomePage'
import { ADD_SAMPLE_ACTION, EDIT_SAMPLE_ACTION, EXPORT_SAMPLES_ACTION, SamplesBoundary } from '../features/samples/SamplesBoundary'
import { appCopy, useLocale } from '../shared/i18n/locale'
import { AppLayout } from './AppLayout'

const SamplesPage = lazy(() => import('../features/samples/SamplesPage'))
const SampleDetailPage = lazy(() => import('../features/samples/SampleDetailPage'))
const SampleExportPage = lazy(() => import('../features/samples/SampleExportPage'))
const SampleNewPage = lazy(() => import('../features/samples/SampleNewPage'))
const SampleEditPage = lazy(() => import('../features/samples/SampleEditPage'))
const ImportPage = lazy(() => import('../features/samples/ImportPage'))
const DashboardPage = lazy(() => import('../features/dashboard/DashboardPage'))
const PublicDashboardPage = lazy(() => import('../features/dashboard/PublicDashboardPage'))
const INTERNAL_DASHBOARD_ACTION = 'dashboard:view_internal'

function NotFoundPage() {
  const { locale } = useLocale()
  const t = appCopy[locale]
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

export function AppRoutes() {
  const { can } = useAuth()
  const { pathname, hash } = useLocation()
  const home = pathname === '/'
  const sampleExportPath = can(EXPORT_SAMPLES_ACTION) ? '/samples/export' : undefined

  useEffect(() => {
    if (home && hash.length > 1) {
      document.getElementById(hash.slice(1))?.scrollIntoView()
    }
  }, [home, hash])

  return (
    <AppLayout
      homeSectionPrefix={home ? '' : '/'}
      focusKey={home ? undefined : pathname}
    >
      {(onOpenSignIn) => (
        <Routes>
          <Route index element={<HomePage dashboardPath="/dashboard" />} />
          <Route path="dashboard" element={<DashboardRoute onOpenSignIn={onOpenSignIn} sampleExportPath={sampleExportPath} />} />
          <Route path="samples" element={<SamplesBoundary onOpenSignIn={onOpenSignIn} />}>
            <Route index element={<SamplesPage />} />
            <Route path="detail" element={<SampleDetailPage />} />
          </Route>
          <Route element={<SamplesBoundary action={EXPORT_SAMPLES_ACTION} onOpenSignIn={onOpenSignIn} />}>
            <Route path="samples/export" element={<SampleExportPage />} />
          </Route>
          <Route element={<SamplesBoundary action={ADD_SAMPLE_ACTION} onOpenSignIn={onOpenSignIn} />}>
            <Route path="samples/new" element={<SampleNewPage />} />
          </Route>
          <Route element={<SamplesBoundary action={EDIT_SAMPLE_ACTION} onOpenSignIn={onOpenSignIn} />}>
            <Route path="samples/edit" element={<SampleEditPage />} />
          </Route>
          <Route element={<SamplesBoundary action="import" onOpenSignIn={onOpenSignIn} />}>
            <Route path="samples/import" element={<ImportPage />} />
          </Route>
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      )}
    </AppLayout>
  )
}
