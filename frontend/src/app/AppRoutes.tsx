import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, Route, Routes, useLocation } from 'react-router'
import { useAuth } from '../features/auth/auth'
import { HomePage } from '../features/homepage/HomePage'
import { EXPORT_SAMPLES_ACTION, SamplesBoundary, VIEW_SAMPLES_ACTION } from '../features/samples/SamplesBoundary'
import { appCopy, useLocale } from '../shared/i18n/locale'
import { AppLayout } from './AppLayout'

const SamplesPage = lazy(() => import('../features/samples/SamplesPage'))
const SampleDetailPage = lazy(() => import('../features/samples/SampleDetailPage'))
const SampleExportPage = lazy(() => import('../features/samples/SampleExportPage'))
const ImportPage = lazy(() => import('../features/samples/ImportPage'))
const DashboardPage = lazy(() => import('../features/dashboard/DashboardPage'))

function NotFoundPage() {
  const { locale } = useLocale()
  const t = appCopy[locale]
  return (
    <section className="mx-auto max-w-6xl px-4 pt-24 pb-20">
      <div className="space-y-4 rounded-2xl border border-brand/15 bg-surface p-6 shadow-card">
        <h1 className="text-2xl font-bold text-editorial">{t.notFound}</h1>
        <Link to="/" className="text-brand underline">{t.home}</Link>
      </div>
    </section>
  )
}

export function AppRoutes() {
  const { can } = useAuth()
  const { locale } = useLocale()
  const { pathname, hash } = useLocation()
  const home = pathname === '/'
  const [heroVisible, setHeroVisible] = useState(true)
  const [prevHome, setPrevHome] = useState(home)
  const sampleExportPath = can(EXPORT_SAMPLES_ACTION) ? '/samples/export' : undefined

  if (home !== prevHome) {
    setPrevHome(home)
    if (home) setHeroVisible(!hash || hash === '#main-content')
  }

  useEffect(() => {
    if (home && hash.length > 1) {
      document.getElementById(hash.slice(1))?.scrollIntoView()
    }
  }, [home, hash])

  return (
    <AppLayout
      headerHidden={home && heroVisible}
      homeSectionPrefix={home ? '' : '/'}
      showSamples={can(VIEW_SAMPLES_ACTION)}
      focusKey={home ? undefined : pathname}
      samplesWorkspace={/^\/samples(?:\/(?:export|import))?\/?$/i.test(pathname)}
    >
      {(onOpenSignIn) => (
        <Routes>
          <Route index element={<HomePage onHeroVisibilityChange={setHeroVisible} sampleExportPath={sampleExportPath} dashboardPath="/dashboard" />} />
          <Route path="dashboard" element={(
            <Suspense fallback={<output className="block px-8 pt-24">{appCopy[locale].loading}</output>}>
              <DashboardPage onOpenSignIn={onOpenSignIn} sampleExportPath={sampleExportPath} />
            </Suspense>
          )} />
          <Route path="samples" element={<SamplesBoundary onOpenSignIn={onOpenSignIn} />}>
            <Route index element={<SamplesPage />} />
            <Route path="detail" element={<SampleDetailPage />} />
          </Route>
          <Route element={<SamplesBoundary action={EXPORT_SAMPLES_ACTION} onOpenSignIn={onOpenSignIn} />}>
            <Route path="samples/export" element={<SampleExportPage />} />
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
