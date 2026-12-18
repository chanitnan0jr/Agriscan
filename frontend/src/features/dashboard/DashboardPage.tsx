import { lazy, Suspense, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router'
import { PageHeading } from '../../shared/ui/PageHeading'
import { StatStrip } from '../../shared/ui/StatStrip'
import { useAuth } from '../auth/auth'
import { ApiError } from '../../shared/api/client'
import { appCopy, useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import { DASHBOARD_ACTION, getDashboard, type DashboardScope, type DashboardSections } from './dashboardApi'
import { parseDashboardCriteria } from './dashboardCriteria'
import { DashboardFilters } from './DashboardFilters'
import { DashboardGeography } from './DashboardGeography'
import PublicHealthSummary from './PublicHealthSummary'
import './chartTokens.css'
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

  if (initializing) return <section className="ws-page"><DashboardLoading /></section>
  if (!session || (granted !== 'own_samples' && granted !== 'lab_all_samples')) return (
    <section className="ws-page">
      <PageHeading title={t.title} />
      <p role="alert" className="ws-surface ws-surface-body text-danger">{t.denied}</p>
    </section>
  )

  function signInAgain() {
    forgetSession()
    onOpenSignIn()
  }

  return <DashboardSession key={session.user.id + ':' + granted} token={session.accessToken} scope={granted}
    onSignIn={signInAgain} sampleExportPath={sampleExportPath} />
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
  const exportLink = valid && sampleExportPath && (
    <Link to={{ pathname: sampleExportPath, search: query }} className="ws-control">{t.exportSamples}</Link>
  )

  return (
    <section className="ws-page ws-stack">
      <PageHeading title={t.title} description={t.subtitle} actions={exportLink || undefined}
        meta={<span className="ws-section-note">{scope === 'lab_all_samples' ? t.lab : t.own}</span>} />
      <DashboardKpis sections={valid ? displayed : undefined} />
      <DashboardFilters criteria={criteria} options={sections?.filter_options} onApply={setSearch} />
      {!valid && <p role="alert" className="ws-surface ws-surface-body text-danger">{t.invalidDates}</p>}
      {valid && (result.isPending || result.isPlaceholderData) && <DashboardLoading />}
      {valid && result.isError && <DashboardError error={result.error} onRetry={() => { void result.refetch() }} onSignIn={onSignIn} />}
      {displayed && valid && <DashboardContent sections={displayed} province={criteria.province} query={query} scope={scope} token={token} />}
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
  const weather = <Suspense fallback={<DashboardLoading />}><WeatherPanel query={query} scope={scope} token={token} /></Suspense>
  if (sections.kpis.total_samples === 0) return (
    <>
      <output className="ws-surface ws-surface-body block text-center text-muted">{t.empty}</output>
      {weather}
    </>
  )

  return (
    <>
      <PublicHealthSummary sections={sections} />
      {weather}
      <DashboardGeography regional={sections.regional} province={province} query={query} scope={scope} token={token} />
      <Suspense fallback={<DashboardLoading />}><DashboardAnalytics sections={sections} /></Suspense>
    </>
  )
}

function topCommodity(commodities: DashboardSections['commodities']) {
  return commodities.distribution.reduce<(typeof commodities.distribution)[number] | undefined>(
    (best, entry) => best && best.sample_count >= entry.sample_count ? best : entry, undefined,
  )?.commodity
}

function DashboardKpis({ sections }: { sections: DashboardSections | undefined }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const number = new Intl.NumberFormat(locale)
  const kpis = sections?.kpis
  return (
    <section aria-label={t.kpiSummary}>
      <StatStrip stats={[
        { label: t.total_samples, value: kpis && number.format(kpis.total_samples) },
        { label: t.positive_samples, value: kpis && number.format(kpis.positive_samples) },
        { label: t.positive_pct, value: kpis && number.format(kpis.positive_pct) + '%' },
        { label: t.provinces_covered, value: kpis && number.format(kpis.provinces_covered) },
        { label: t.topCommodity, value: sections && topCommodity(sections.commodities) },
        { label: t.active_toxins_detected, value: kpis && number.format(kpis.active_toxins_detected) },
      ]} />
    </section>
  )
}

function DashboardLoading() {
  const { locale } = useLocale()
  return (
    <output className="ws-surface ws-surface-body dash-loading">
      <Loader2 aria-hidden="true" className="ws-spinner size-5" />{appCopy[locale].loading}
    </output>
  )
}

function DashboardError({ error, onRetry, onSignIn }: { error: Error; onRetry: () => void; onSignIn: () => void }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  if (error instanceof ApiError && error.status === 403) return <p role="alert" className="ws-surface ws-surface-body text-danger">{t.denied}</p>
  const expired = error instanceof ApiError && error.status === 401
  return (
    <div role="alert" className="ws-surface ws-surface-body dash-section-head">
      <p className="text-danger">{expired ? t.expired : t.error}</p>
      <button type="button" className="ws-control ws-primary" onClick={expired ? onSignIn : onRetry}>
        {expired ? appCopy[locale].signIn : t.retry}
      </button>
    </div>
  )
}
