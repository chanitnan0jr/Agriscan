import { lazy, Suspense, useState } from 'react'
import { Database, FlaskConical, MapPin, Percent, Wheat, Zap } from 'lucide-react'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router'
import { useAuth } from '../auth/auth'
import { ApiError } from '../../shared/api/client'
import { appCopy, useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import { DASHBOARD_ACTION, getDashboard, type DashboardScope, type DashboardSections } from './dashboardApi'
import { parseDashboardCriteria } from './dashboardCriteria'
import { DashboardFilters } from './DashboardFilters'
import { DashboardGeography } from './DashboardGeography'
import PublicHealthSummary from './PublicHealthSummary'
import KPICards from './KPICards'
import './Dashboard.css'

const DashboardAnalytics = lazy(() => import('./DashboardAnalytics').then((module) => ({ default: module.DashboardAnalytics })))
const WeatherPanel = lazy(() => import('./WeatherPanel').then((module) => ({ default: module.WeatherPanel })))

type DashboardProps = { onOpenSignIn: () => void; sampleExportPath: string | undefined }
type WorkspaceProps = {
  token: string
  scope: DashboardScope
  onSignIn: () => void
  sampleExportPath: string | undefined
}

export default function DashboardPage({ onOpenSignIn, sampleExportPath }: DashboardProps) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const { session, initializing, forgetSession } = useAuth()
  const granted = session?.permissions.find((item) => item.action === DASHBOARD_ACTION)?.data_scope

  if (initializing) return <section className="dashboard-workspace"><output>{appCopy[locale].loading}</output></section>
  if (!session) return <DashboardGate title={t.signIn} onSignIn={onOpenSignIn} />
  if (granted !== 'own_samples' && granted !== 'lab_all_samples') return <DashboardGate title={t.denied} />

  function signInAgain() {
    forgetSession()
    onOpenSignIn()
  }

  return <DashboardSession key={session.user.id + ':' + granted} token={session.accessToken} scope={granted}
    onSignIn={signInAgain} sampleExportPath={sampleExportPath} />
}

function DashboardGate({ title, onSignIn }: { title: string; onSignIn?: () => void }) {
  const { locale } = useLocale()
  return (
    <section className="dashboard-workspace">
      <div className="dash-panel mx-auto max-w-xl">
        <h1 className="text-2xl font-semibold">{title}</h1>
        {onSignIn && <button type="button" className="dash-control dash-primary mt-4" onClick={onSignIn}>{appCopy[locale].signIn}</button>}
      </div>
    </section>
  )
}

function DashboardSession(props: WorkspaceProps) {
  const [client] = useState(() => new QueryClient({
    defaultOptions: { queries: { staleTime: 30_000, retry: false, refetchOnWindowFocus: false } },
  }))
  return <QueryClientProvider client={client}><DashboardWorkspace {...props} /></QueryClientProvider>
}

function DashboardWorkspace({ token, scope, onSignIn, sampleExportPath }: WorkspaceProps) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const [search, setSearch] = useSearchParams()
  const { criteria, query, valid } = parseDashboardCriteria(search)
  const result = useQuery({
    queryKey: ['dashboard', scope, query],
    queryFn: ({ signal }) => getDashboard(query, scope, token, signal),
    enabled: valid,
    placeholderData: (previous) => previous,
  })
  const accessRejected = result.error instanceof ApiError && (result.error.status === 401 || result.error.status === 403)
  const sections = accessRejected ? undefined : result.data
  const displayed = result.isPlaceholderData ? undefined : sections

  return (
    <section className="dashboard-workspace">
      <div className="mx-auto max-w-[1920px] space-y-8">
        <h1 className="sr-only">{t.title}</h1>
        <p className="sr-only">{scope === 'lab_all_samples' ? t.lab : t.own}</p>
        <DashboardFilters criteria={criteria} options={sections?.filter_options} onApply={setSearch}
          actions={valid && sampleExportPath && (
            <Link to={{ pathname: sampleExportPath, search: query }} className="dash-control">{t.exportSamples}</Link>
          )} />
        {!valid && <p role="alert" className="dash-panel text-danger">{t.invalidDates}</p>}
        {valid && (result.isPending || result.isPlaceholderData) && <DashboardLoading />}
        {valid && result.isError && <DashboardError error={result.error} onRetry={() => { void result.refetch() }} onSignIn={onSignIn} />}
        {displayed && valid && <DashboardContent sections={displayed} province={criteria.province} query={query} scope={scope} token={token} />}
      </div>
    </section>
  )
}

function DashboardContent({ sections, province, query, scope, token }: {
  sections: DashboardSections
  province: string
  query: string
  scope: DashboardScope
  token: string
}) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  if (sections.kpis.total_samples === 0) return (
    <>
      <p className="dash-panel border-dashed p-12 text-center text-muted">{t.empty}</p>
      <Suspense fallback={<DashboardLoading />}><WeatherPanel query={query} scope={scope} token={token} /></Suspense>
    </>
  )

  return (
    <>
      <PublicHealthSummary sections={sections} />
      <DashboardKpis sections={sections} province={province} scope={scope} />
      <Suspense fallback={<DashboardLoading />}><WeatherPanel query={query} scope={scope} token={token} /></Suspense>
      <DashboardGeography regional={sections.regional} province={province} query={query} scope={scope} token={token} />
      <Suspense fallback={<DashboardLoading />}><DashboardAnalytics sections={sections} /></Suspense>
    </>
  )
}

function DashboardKpis({ sections, province, scope }: {
  sections: DashboardSections
  province: string
  scope: DashboardScope
}) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const number = new Intl.NumberFormat(locale)
  const { kpis, commodities } = sections
  const top = commodities.distribution.reduce<(typeof commodities.distribution)[number] | undefined>(
    (best, entry) => best && best.sample_count >= entry.sample_count ? best : entry, undefined,
  )
  const reportingScope = scope === 'lab_all_samples' ? t.lab : t.own

  return (
    <section className="overflow-hidden rounded-gfs-card border border-gfs-maroon/15 bg-white shadow-gfs-card dark:border-white/10 dark:bg-slate-900/80">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-gfs-maroon/10 bg-white p-5 md:p-6 dark:border-white/10 dark:bg-slate-900">
        <div className="flex items-center gap-3">
          <span className="h-6 w-1.5 rounded-full bg-gfs-gold" />
          <div>
            <h2 className="text-xl font-bold tracking-tight text-gfs-maroon dark:text-white">{t.kpiSummary}</h2>
            <p className="mt-0.5 text-xs font-medium text-gfs-text-muted">{t.subtitle}</p>
          </div>
        </div>
        <div className="text-end text-xs font-bold text-gfs-text-muted">
          <p className="text-[10px] uppercase tracking-wider">{t.reportingScope}</p>
          <p className="text-gfs-maroon dark:text-gfs-gold">{province || reportingScope}</p>
        </div>
      </header>
      <KPICards label={t.kpiSummary} cards={[
        { label: t.total_samples, value: number.format(kpis.total_samples), icon: Database, context: reportingScope },
        { label: t.positive_samples, value: number.format(kpis.positive_samples), icon: Zap, context: t.detected },
        { label: t.positive_pct, value: number.format(kpis.positive_pct) + '%', icon: Percent, context: t.total_samples },
        { label: t.provinces_covered, value: number.format(kpis.provinces_covered), icon: MapPin, context: t.regionTotals },
        { label: t.topCommodity, value: top?.commodity ?? '—', icon: Wheat, context: t.sub_type },
        { label: t.active_toxins_detected, value: number.format(kpis.active_toxins_detected), icon: FlaskConical, context: t.tested, accent: 'red' },
      ]} />
    </section>
  )
}

function DashboardLoading() {
  const { locale } = useLocale()
  return <output className="dash-panel block">{appCopy[locale].loading}</output>
}

function DashboardError({ error, onRetry, onSignIn }: { error: Error; onRetry: () => void; onSignIn: () => void }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  if (error instanceof ApiError && error.status === 403) return <p role="alert" className="dash-panel text-danger">{t.denied}</p>
  const expired = error instanceof ApiError && error.status === 401
  return (
    <div role="alert" className="dash-panel flex flex-wrap items-center justify-between gap-3">
      <p className="text-danger">{expired ? t.expired : t.error}</p>
      <button type="button" className="dash-control" onClick={expired ? onSignIn : onRetry}>
        {expired ? appCopy[locale].signIn : t.retry}
      </button>
    </div>
  )
}
