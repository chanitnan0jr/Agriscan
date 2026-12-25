import { useState, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider, useQuery, type UseQueryResult } from '@tanstack/react-query'
import { formatDateTime } from '../../shared/i18n/date'
import { appCopy, fillTemplate, useLocale, type Locale } from '../../shared/i18n/locale'
import { PageHeading } from '../../shared/ui/PageHeading'
import { StatStrip } from '../../shared/ui/StatStrip'
import { PublicCoContamination } from './PublicCoContamination'
import { PublicHeatmap } from './PublicHeatmap'
import { PublicRateTable } from './PublicRateTable'
import { PublicValue } from './PublicValue'
import { PublicWeather } from './PublicWeather'
import { formatCount, formatPercent, publicCopy } from './publicCopy'
import { getConfiguredSnapshotUrl, publicSnapshotQueryOptions, type PublicSnapshotResult } from './snapshotApi'
import './chartTokens.css'
import './PublicDashboard.css'

type Sections = PublicSnapshotResult['snapshot']['sections']

function isFullySuppressed(sections: Sections): boolean {
  return sections.kpis === null &&
    sections.regional.provinces.length === 0 && sections.regional.regions.length === 0 &&
    sections.commodities.distribution.length === 0 && sections.toxins.distribution.length === 0 &&
    sections.heatmap.cells.length === 0 && sections.co_contamination.summary === null
}

function DataTime({ result }: { result: PublicSnapshotResult }) {
  const { locale } = useLocale()
  const t = publicCopy[locale]
  const { snapshot, freshness } = result
  const stale = freshness === 'stale'
  const through = snapshot.data_through
  const iso = through ?? snapshot.generated_at
  return (
    <span className="public-meta">
      <span className="ws-status" data-tone={stale ? 'in_progress' : 'completed'}><i aria-hidden="true" />{stale ? t.statusStale : t.statusCurrent}</span>
      <span>{through === null ? t.periodNotPublished + ' · ' + t.generatedAt : t.dataThrough}: <time dateTime={iso}>{formatDateTime(iso)}</time></span>
    </span>
  )
}

function Notices({ result }: { result: PublicSnapshotResult }) {
  const { locale } = useLocale()
  const t = publicCopy[locale]
  return (
    <output className="public-notices">
      {result.freshness === 'stale' && <p className="public-notice" data-tone="warning">{fillTemplate(t.staleNote, { time: formatDateTime(result.snapshot.expires_at) })}</p>}
      {result.source === 'cache' && <p className="public-notice" data-tone="info">{t.cachedNote}</p>}
      <p className="public-notice">{t.privacyNote}</p>
      {isFullySuppressed(result.snapshot.sections) && <p className="public-notice" data-tone="warning">{t.allSuppressed}</p>}
    </output>
  )
}

function suppressedNote(locale: Locale, count: number | null | undefined): string | null {
  if (count === undefined || count === 0) return null
  const t = publicCopy[locale]
  return count === null ? t.suppressedUnknown : fillTemplate(t.suppressedGroups, { count: new Intl.NumberFormat(locale).format(count) })
}

function Section({ id, title, suppressed, empty, children }: {
  id: string; title: string; suppressed?: number | null; empty: boolean; children: ReactNode
}) {
  const { locale } = useLocale()
  const note = suppressedNote(locale, suppressed)
  return (
    <section className="ws-surface" aria-labelledby={id}>
      <div className="ws-surface-body">
        <h2 id={id} className="ws-section-title">{title}</h2>
        {note && <p className="ws-section-note">{note}</p>}
      </div>
      {empty ? <div className="ws-surface-body"><p className="ws-section-note">{publicCopy[locale].noData}</p></div> : children}
    </section>
  )
}

function Summary({ kpis }: { kpis: Sections['kpis'] }) {
  const { locale } = useLocale()
  const t = publicCopy[locale]
  const cell = (value: string | null) => <PublicValue value={value} />
  return (
    <StatStrip stats={[
      { label: t.totalSamples, value: cell(formatCount(locale, kpis?.total_samples ?? null)) },
      { label: t.positiveSamples, value: cell(formatCount(locale, kpis?.positive_samples ?? null)) },
      { label: t.positivePct, value: cell(formatPercent(locale, kpis?.positive_pct ?? null)) },
      { label: t.provincesCovered, value: cell(formatCount(locale, kpis?.provinces_covered ?? null)) },
      { label: t.toxinsDetected, value: cell(formatCount(locale, kpis?.active_toxins_detected ?? null)) },
    ]} />
  )
}

function Regional({ sections }: { sections: Sections }) {
  const { locale } = useLocale()
  const t = publicCopy[locale]
  const { provinces, regions, suppressed_count: suppressed } = sections.regional
  return (
    <Section id="public-regional" title={t.regional} suppressed={suppressed} empty={provinces.length === 0 && regions.length === 0}>
      <div className="ws-surface-body">
        <PublicRateTable caption={t.regions} labels={{ name: t.region, total: t.samples }}
          rows={regions.map((row) => ({ key: row.region, name: row.region, total: row.sample_count, positive: row.positive_count, pct: row.positive_pct }))} />
      </div>
      <div className="ws-surface-body">
        <PublicRateTable caption={t.provinces} labels={{ name: t.province, detail: t.dominantToxin, total: t.samples }}
          rows={provinces.map((row) => ({ key: row.province, name: `${row.province} (${row.region})`, detail: row.dominant_toxin, total: row.sample_count, positive: row.positive_count, pct: row.positive_pct }))} />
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
      <Section id="public-commodities" title={t.commodities} suppressed={commodities.suppressed_count} empty={commodities.distribution.length === 0}>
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
      <Section id="public-heatmap" title={t.heatmap} empty={heatmap.cells.length === 0}>
        <div className="ws-surface-body">
          <p className="ws-section-note">{t.heatmapNote}</p>
          <PublicHeatmap heatmap={heatmap} />
        </div>
      </Section>
      <Section id="public-co" title={t.coContamination} empty={false}>
        <div className="ws-surface-body"><PublicCoContamination data={co} /></div>
      </Section>
    </>
  )
}

function Content({ result }: { result: PublicSnapshotResult }) {
  const { locale } = useLocale()
  const t = publicCopy[locale]
  const { sections, weather } = result.snapshot
  return (
    <>
      <Notices result={result} />
      <Summary kpis={sections.kpis} />
      <Regional sections={sections} />
      <Breakdowns sections={sections} />
      <Section id="public-weather" title={t.weather} empty={false}>
        <div className="ws-surface-body"><PublicWeather weather={weather} /></div>
      </Section>
    </>
  )
}

function Body({ url, query }: { url: string; query: UseQueryResult<PublicSnapshotResult> }) {
  const { locale } = useLocale()
  const t = publicCopy[locale]
  if (url === '') return <p className="public-notice" role="alert" data-tone="warning">{t.notConfigured}</p>
  if (query.isError) {
    return (
      <div className="public-notice" role="alert" data-tone="danger">
        <p>{t.error}</p>
        <button type="button" className="ws-control" onClick={() => { void query.refetch() }}>{t.retry}</button>
      </div>
    )
  }
  if (!query.data) return <p className="public-notice"><span className="ws-spinner" aria-hidden="true" /><output>{t.loading}</output></p>
  return <Content result={query.data} />
}

function PublicDashboard({ onOpenSignIn }: { onOpenSignIn?: (() => void) | undefined }) {
  const { locale } = useLocale()
  const t = publicCopy[locale]
  const url = getConfiguredSnapshotUrl()
  const query = useQuery({ ...publicSnapshotQueryOptions(url), enabled: url !== '' })
  return (
    <section className="ws-page public-dashboard">
      <PageHeading title={appCopy[locale].dashboard} meta={query.data && <DataTime result={query.data} />} description={t.description} />
      <Body url={url} query={query} />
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
  const [client] = useState(() => new QueryClient())
  return <QueryClientProvider client={client}><PublicDashboard onOpenSignIn={onOpenSignIn} /></QueryClientProvider>
}
