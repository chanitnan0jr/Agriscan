import { useState, type ReactNode } from 'react'
import { QueryClientProvider, useQuery, type UseQueryResult } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { createQueryClient } from '../../shared/api/queryClient'
import { formatDateTime } from '../../shared/i18n/date'
import { appCopy, fillTemplate, useLocale } from '../../shared/i18n/locale'
import { PageHeading } from '../../shared/ui/PageHeading'
import { StatStrip } from '../../shared/ui/StatStrip'
import { PublicCoContamination } from './PublicCoContamination'
import { PublicHeatmap } from './PublicHeatmap'
import PublicProvinceMap from './PublicProvinceMap'
import { PublicRateTable } from './PublicRateTable'
import { PublicValue } from './PublicValue'
import { PublicWeather } from './PublicWeather'
import { dashboardCopy } from './copy'
import { formatCount, formatPercent, publicCopy } from './publicCopy'
import { getConfiguredSnapshotUrl, getSnapshotFreshness, publicSnapshotQueryOptions, type PublicSnapshotResult } from './snapshotApi'
import './chartTokens.css'
import './PublicDashboard.css'

type Sections = PublicSnapshotResult['snapshot']['sections']

function DataTime({ result, stale }: { result: PublicSnapshotResult; stale: boolean }) {
  const { locale } = useLocale()
  const t = publicCopy[locale]
  const { snapshot } = result
  const through = snapshot.data_through
  const iso = through ?? snapshot.generated_at
  return (
    <span className="public-meta">
      <span className="ws-status" data-tone={stale ? 'in_progress' : 'completed'}><i aria-hidden="true" />{stale ? t.statusStale : t.statusCurrent}</span>
      <span>{through === null ? t.periodNotPublished + ' · ' + t.generatedAt : t.dataThrough}: <time dateTime={iso}>{formatDateTime(iso)}</time></span>
    </span>
  )
}

function Notices({ result, stale }: { result: PublicSnapshotResult; stale: boolean }) {
  const { locale } = useLocale()
  const t = publicCopy[locale]
  return (
    <output className="public-notices">
      {stale && <p className="public-notice" data-tone="warning">{fillTemplate(t.staleNote, { time: formatDateTime(result.snapshot.expires_at) })}</p>}
      {result.source === 'cache' && <p className="public-notice" data-tone="info">{t.cachedNote}</p>}
      <p className="public-notice">{t.groupNote}</p>
    </output>
  )
}

function Section({ id, title, empty, children }: {
  id: string; title: string; empty: boolean; children: ReactNode
}) {
  const { locale } = useLocale()
  return (
    <section className="ws-surface" aria-labelledby={id}>
      <div className="ws-surface-body">
        <h2 id={id} className="ws-section-title">{title}</h2>
      </div>
      {empty ? <div className="ws-surface-body"><p className="ws-section-note">{publicCopy[locale].noData}</p></div> : children}
    </section>
  )
}

function Summary({ kpis }: { kpis: Sections['kpis'] }) {
  const { locale } = useLocale()
  const t = publicCopy[locale]
  const cell = (value: string) => <PublicValue value={value} />
  return (
    <StatStrip stats={[
      { label: t.totalSamples, value: cell(formatCount(locale, kpis.total_samples)) },
      { label: t.positiveSamples, value: cell(formatCount(locale, kpis.positive_samples)) },
      { label: t.positivePct, value: cell(formatPercent(locale, kpis.positive_pct)) },
      { label: t.provincesCovered, value: cell(formatCount(locale, kpis.provinces_covered)) },
      { label: t.toxinsDetected, value: cell(formatCount(locale, kpis.active_toxins_detected)) },
    ]} />
  )
}

function Regional({ sections }: { sections: Sections }) {
  const { locale } = useLocale()
  const t = publicCopy[locale]
  const { provinces, regions } = sections.regional
  return (
    <Section id="public-regional" title={t.regional} empty={provinces.length === 0 && regions.length === 0}>
      <div className="ws-surface-body public-regional-overview">
        <PublicProvinceMap rows={provinces} />
        <div className="ws-surface-body public-regions">
          <PublicRateTable caption={t.regions} labels={{ name: t.region, total: t.samples }}
            rows={regions.map((row) => ({ key: row.region, name: row.region, total: row.sample_count, positive: row.positive_count, pct: row.positive_pct }))} />
        </div>
      </div>
      <div className="ws-surface-body">
        <PublicRateTable caption={t.provinces} labels={{ name: t.province, detail: t.dominantToxin, total: t.samples }}
          rows={provinces.map((row) => ({
            key: row.province,
            name: row.region ? `${row.province} (${row.region})` : row.province,
            detail: row.dominant_toxin === 'None' ? dashboardCopy[locale].noneDetected : row.dominant_toxin,
            total: row.sample_count,
            positive: row.positive_count,
            pct: row.positive_pct,
          }))} />
      </div>
    </Section>
  )
}

function Breakdowns({ sections }: { sections: Sections }) {
  const { locale } = useLocale()
  const t = publicCopy[locale]
  const { commodities, toxins, heatmap, co_contamination: co } = sections
  return (
    <>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Section id="public-commodities" title={t.commodities} empty={commodities.distribution.length === 0}>
          <div className="ws-surface-body">
            <PublicRateTable caption={t.commodities} labels={{ name: t.commodity, total: t.samples }}
              rows={commodities.distribution.map((row) => ({ key: row.commodity, name: row.commodity, total: row.sample_count, positive: row.positive_count, pct: row.positive_pct }))} />
          </div>
        </Section>
        <Section id="public-toxins" title={t.toxins} empty={toxins.distribution.length === 0}>
          <div className="ws-surface-body">
            <PublicRateTable caption={t.toxins} labels={{ name: t.toxin, total: t.tested }}
              rows={toxins.distribution.map((row) => ({ key: row.toxin_code, name: `${row.label} (${row.toxin_code})`, total: row.tested_count, positive: row.positive_count, pct: row.positive_pct }))} />
          </div>
        </Section>
      </div>
      <Section id="public-heatmap" title={t.heatmap} empty={heatmap.cells.length === 0}>
        <div className="ws-surface-body">
          <p className="ws-section-note">{t.heatmapNote}</p>
          <PublicHeatmap heatmap={heatmap} />
        </div>
      </Section>
      <Section id="public-co" title={t.coContamination} empty={sections.kpis.total_samples === 0}>
        <div className="ws-surface-body"><PublicCoContamination data={co} /></div>
      </Section>
    </>
  )
}

function Content({ result, stale }: { result: PublicSnapshotResult; stale: boolean }) {
  const { locale } = useLocale()
  const t = publicCopy[locale]
  const { sections, weather } = result.snapshot
  return (
    <>
      <Notices result={result} stale={stale} />
      <Summary kpis={sections.kpis} />
      <Regional sections={sections} />
      <Breakdowns sections={sections} />
      <Section id="public-weather" title={t.weather} empty={false}>
        <div className="ws-surface-body"><PublicWeather weather={weather} /></div>
      </Section>
    </>
  )
}

function Body({ url, query, stale }: { url: string; query: UseQueryResult<PublicSnapshotResult>; stale: boolean }) {
  const { locale } = useLocale()
  const t = publicCopy[locale]
  if (url === '') return <p className="public-notice" role="alert" data-tone="warning">{t.notConfigured}</p>
  if (query.data) return <Content result={query.data} stale={stale} />
  if (query.isError) {
    return (
      <div className="public-notice" role="alert" data-tone="danger">
        <p>{t.error}</p>
        <button type="button" className="ws-control" onClick={() => { void query.refetch() }}>{t.retry}</button>
      </div>
    )
  }
  return <p className="public-notice"><Loader2 aria-hidden="true" className="ws-spinner size-5 text-brand" /><output>{t.loading}</output></p>
}

function PublicDashboard({ onOpenSignIn }: { onOpenSignIn?: (() => void) | undefined }) {
  const { locale } = useLocale()
  const t = publicCopy[locale]
  const url = getConfiguredSnapshotUrl()
  const query = useQuery({ ...publicSnapshotQueryOptions(url), enabled: url !== '' })
  // `isStale` renders the page again when the file expires; it is also true after a failed early refresh.
  const { data, isStale } = query
  const stale = data !== undefined && isStale && getSnapshotFreshness(data.snapshot) === 'stale'
  return (
    <section className="ws-page public-dashboard">
      <PageHeading title={appCopy[locale].dashboard} meta={data && <DataTime result={data} stale={stale} />} description={t.description} />
      <Body url={url} query={query} stale={stale} />
      {onOpenSignIn && (
        <p className="ws-section-note flex flex-wrap items-center gap-3">
          {t.signInHint}
          <button type="button" className="ws-control" onClick={onOpenSignIn}>{appCopy[locale].signIn}</button>
        </p>
      )}
    </section>
  )
}

/** onOpenSignIn is passed only for anonymous visitors; signed-in accounts without internal access get no prompt. */
export default function PublicDashboardPage({ onOpenSignIn }: { onOpenSignIn?: (() => void) | undefined }) {
  const [client] = useState(() => createQueryClient())
  return <QueryClientProvider client={client}><PublicDashboard onOpenSignIn={onOpenSignIn} /></QueryClientProvider>
}
