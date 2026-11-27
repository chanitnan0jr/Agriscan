import { useState } from 'react'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router'
import { useAuth } from '../auth/auth'
import { ApiError } from '../../shared/api/client'
import { appCopy, useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import { DASHBOARD_ACTION, getDashboard, type DashboardScope, type DashboardSections } from './dashboardApi'
import { parseDashboardCriteria } from './dashboardCriteria'
import { DashboardAnalytics } from './DashboardAnalytics'
import { DashboardFilters } from './DashboardFilters'
import { DashboardGeography } from './DashboardGeography'
import { WeatherPanel } from './WeatherPanel'
import './Dashboard.css'

type DashboardProps = { onOpenSignIn: () => void; sampleExportPath: string | undefined }
type WorkspaceProps = {
  token: string
  scope: DashboardScope
  onSignIn: () => void
  sampleExportPath: string | undefined
}

const dashboardMetrics = ['total_samples', 'positive_samples', 'positive_pct', 'provinces_covered', 'active_toxins_detected'] as const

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
  const sections = result.data
  const displayed = result.isPlaceholderData ? undefined : sections

  return (
    <section className="dashboard-workspace space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{t.title}</h1>
          <p className="mt-1 text-muted">{t.subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-muted">{scope === 'lab_all_samples' ? t.lab : t.own}</p>
          {valid && sampleExportPath && <Link to={{ pathname: sampleExportPath, search: query }} className="dash-control">
            {t.exportSamples}
          </Link>}
        </div>
      </header>
      <DashboardFilters key={search.toString()} criteria={criteria} options={sections?.filter_options} onApply={setSearch} />
      {!valid && <p role="alert" className="dash-panel text-danger">{t.invalidDates}</p>}
      {valid && (result.isPending || result.isPlaceholderData) && <output className="dash-panel block">{appCopy[locale].loading}</output>}
      {valid && result.isError && <DashboardError error={result.error} onRetry={() => { void result.refetch() }} onSignIn={onSignIn} />}
      {displayed && valid && (
        <DashboardContent sections={displayed} province={criteria.province} query={query} scope={scope} token={token} />
      )}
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
  const number = new Intl.NumberFormat(locale)
  const kpis = sections.kpis

  return (
    <>
      <dl className="dash-panel grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {dashboardMetrics.map((metric) => <div key={metric} className="border-s border-brand/15 ps-3">
          <dt className="text-sm text-muted">{t[metric]}</dt>
          <dd className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">
            {number.format(kpis[metric])}{metric === 'positive_pct' && '%'}
          </dd>
        </div>)}
      </dl>
      {kpis.total_samples === 0 ? <p className="dash-panel text-muted">{t.empty}</p> : (
        <>
          <DashboardGeography regional={sections.regional} province={province} query={query} />
          <DashboardAnalytics sections={sections} />
        </>
      )}
      <WeatherPanel query={query} scope={scope} token={token} />
    </>
  )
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
