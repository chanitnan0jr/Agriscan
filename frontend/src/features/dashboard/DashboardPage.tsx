import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react'
import { Database, FlaskConical, Loader2, MapPin, Microscope, Percent, Wheat, type LucideIcon } from 'lucide-react'
import { QueryClientProvider, useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router'
import { formatDateTime } from '../../shared/i18n/date'
import { PageHeading } from '../../shared/ui/PageHeading'
import { usePageTitle } from '../../shared/ui/usePageTitle'
import { useAuth } from '../auth/auth'
import { ApiError } from '../../shared/api/client'
import { createQueryClient } from '../../shared/api/queryClient'
import { appCopy, useLocale, type Locale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import { DASHBOARD_ACTION, getDashboard, type DashboardScope, type DashboardSections } from './dashboardApi'
import { parseDashboardCriteria } from './dashboardCriteria'
import { DashboardCard } from './DashboardCard'
import { DashboardFilters } from './DashboardFilters'
import { DashboardGeography } from './DashboardGeography'
import { highestRiskCommodity } from './riskSummary'
import PublicHealthSummary from './PublicHealthSummary'
import './chartTokens.css'
import './Dashboard.css'

const DashboardAnalytics = lazy(() => import('./DashboardAnalytics').then((module) => ({ default: module.DashboardAnalytics })))
const WeatherPanel = lazy(() => import('./EnvironmentalKinetics').then((module) => ({ default: module.WeatherPanel })))

type IconType = LucideIcon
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
  const [client] = useState(() => createQueryClient({
    defaultOptions: { queries: { staleTime: 30_000, retry: false, refetchOnWindowFocus: false } },
  }))
  return <QueryClientProvider client={client}><DashboardWorkspace {...props} /></QueryClientProvider>
}

type DashboardData = { sections: DashboardSections; query: string; province: string[] }

function DashboardWorkspace({ token, scope, onSignIn, sampleExportPath }: WorkspaceProps) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const [search, setSearch] = useSearchParams()
  const { criteria, query, valid } = useMemo(() => parseDashboardCriteria(search), [search])
  const result = useQuery({
    queryKey: ['dashboard', scope, query],
    queryFn: async ({ signal }) => ({ sections: await getDashboard(query, scope, token, signal), query, province: criteria.province }),
    enabled: valid,
    placeholderData: (previous) => previous,
  })
  usePageTitle(t.title)
  const accessRejected = result.error instanceof ApiError && (result.error.status === 401 || result.error.status === 403)
  const placeholder = valid && result.isPlaceholderData
  const data = accessRejected || !valid ? undefined : result.data
  const exportLink = data && sampleExportPath && (
    <Link to={{ pathname: sampleExportPath, search: data.query }} className="ws-control db-pill">{t.exportSamples}</Link>
  )

  return (
    <section className="ws-page db-page">
      <h1 className="sr-only">{t.title}</h1>
      <DashboardFilters criteria={criteria} valid={valid} options={data?.sections.filter_options} onApply={setSearch} />
      {!valid && <p role="alert" className="ws-surface ws-surface-body text-danger">{t.invalidDates}</p>}
      {valid && result.isPending && <DashboardLoading />}
      {placeholder && <div className="db-loading-float"><DashboardLoading /></div>}
      {valid && result.isError && <DashboardError error={result.error} onRetry={() => { void result.refetch() }} onSignIn={onSignIn} />}
      {data && (
        <div className="db-content" inert={placeholder} aria-busy={placeholder}>
          <DashboardContent sections={data.sections} province={data.province} query={data.query} scope={scope} token={token}
            exportLink={exportLink || undefined} />
        </div>
      )}
      <footer className="db-footer">
        {[t.footer.replace('{n}', footerTotal(valid, data, placeholder, locale)),
          ...(result.dataUpdatedAt > 0 ? [t.footerUpdated.replace('{x}', formatDateTime(new Date(result.dataUpdatedAt).toISOString()))] : [])].join(' · ')}
      </footer>
    </section>
  )
}

function footerTotal(valid: boolean, data: DashboardData | undefined, placeholder: boolean, locale: Locale) {
  if (placeholder) return '—'
  if (!valid || !data) return '0'
  return new Intl.NumberFormat(locale).format(data.sections.kpis.total_samples)
}

function DashboardContent({ sections, province, query, scope, token, exportLink }: {
  sections: DashboardSections
  exportLink: ReactNode
  province: readonly string[]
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
      <DashboardKpis sections={sections} scope={scope} exportLink={exportLink} />
      {weather}
    </>
  )

  return (
    <>
      <PublicHealthSummary sections={sections} />
      <DashboardKpis sections={sections} scope={scope} exportLink={exportLink} />
      {weather}
      <DashboardGeography regional={sections.regional} province={province} query={query} scope={scope} token={token} />
      <Suspense fallback={<DashboardLoading />}><DashboardAnalytics sections={sections} /></Suspense>
    </>
  )
}

function DashboardKpis({ sections, scope, exportLink }: { sections: DashboardSections; scope: DashboardScope; exportLink: ReactNode }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const number = new Intl.NumberFormat(locale)
  const { kpis } = sections
  const riskiest = highestRiskCommodity(sections.commodities.distribution)
  const tiles: readonly [IconType, string, string, string][] = [
    [Database, t.total_samples, number.format(kpis.total_samples), t.kpiCaption_total],
    [FlaskConical, t.positive_samples, number.format(kpis.positive_samples), t.kpiCaption_positive],
    [Percent, t.positive_pct, number.format(kpis.positive_pct) + '%', t.kpiCaption_rate],
    [MapPin, t.provinces_covered, number.format(kpis.provinces_covered), t.kpiCaption_provinces],
    [Wheat, t.highestRisk, riskiest?.commodity ?? '—', riskiest
      ? t.kpiCaption_commodity.replace('{pct}', number.format(riskiest.positive_pct)).replace('{n}', number.format(riskiest.sample_count))
      : t.notEnoughSamples],
    [Microscope, t.active_toxins_detected, number.format(kpis.active_toxins_detected), t.kpiCaption_toxins],
  ]
  return (
    <DashboardCard title={t.kpiSummary} subtitle={t.kpiSubtitle} flush actions={<>
      <dl className="db-meta">
        <div><dt>{t.dataRefresh}</dt><dd>{t.live}</dd></div>
        <div><dt>{t.reportingScope}</dt><dd data-brand>{scope === 'lab_all_samples' ? t.scopeValue : t.own}</dd></div>
      </dl>
      {exportLink}
    </>}>
      <div className="db-kpis">
        {tiles.map(([Icon, label, value, caption]) => (
          <div key={label} className="db-kpi">
            <div className="db-kpi-row">
              <span className="db-kpi-label"><span className="db-chip"><Icon aria-hidden="true" className="size-4" /></span>{label}</span>
              <b className="db-kpi-value">{value}</b>
            </div>
            <p className="db-kpi-caption">{caption}</p>
          </div>
        ))}
      </div>
    </DashboardCard>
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
