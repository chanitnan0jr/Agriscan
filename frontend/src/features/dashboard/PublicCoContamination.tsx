import { StatStrip } from '../../shared/ui/StatStrip'
import { useLocale } from '../../shared/i18n/locale'
import type { PublicSnapshot } from './snapshotApi'
import { formatCount, formatDecimal, formatPercent, publicCopy } from './publicCopy'
import { PublicTableScroll } from './PublicTableScroll'
import { PublicValue } from './PublicValue'

type CoContamination = PublicSnapshot['sections']['co_contamination']

function ToxinsPerSample({ buckets }: { buckets: Exclude<CoContamination['toxins_per_sample'], readonly []> }) {
  const { locale } = useLocale()
  const t = publicCopy[locale]
  const rows: readonly (readonly [string, number | null])[] = [
    [t.oneToxin, buckets['1']],
    [t.twoToxins, buckets['2']],
    [t.threeToxins, buckets['3']],
    [t.fourPlusToxins, buckets['4+']],
  ]
  return (
    <dl className="public-buckets">
      {rows.map(([label, value]) => (
        <div key={label}><dt>{label}</dt><dd><PublicValue value={formatCount(locale, value)} /></dd></div>
      ))}
    </dl>
  )
}

export function PublicCoContamination({ data }: { data: CoContamination }) {
  const { locale } = useLocale()
  const t = publicCopy[locale]
  const { summary, toxins_per_sample: buckets, intersections } = data
  const empty = summary === null && Array.isArray(buckets) && intersections.length === 0
  if (empty) return <p className="ws-section-note">{t.noData}</p>
  return (
    <div className="ws-stack">
      <StatStrip stats={[
        { label: t.avgToxins, value: <PublicValue value={formatDecimal(locale, summary?.avg_toxins_per_sample ?? null)} /> },
        { label: t.twoPlus, value: <PublicValue value={formatPercent(locale, summary?.pct_two_plus ?? null)} /> },
        { label: t.threePlus, value: <PublicValue value={formatPercent(locale, summary?.pct_three_plus ?? null)} /> },
        { label: t.commonPair, value: <span className="public-pair"><PublicValue value={summary?.most_common_pair ?? null} /></span> },
      ]} />
      {!Array.isArray(buckets) && <section aria-label={t.toxinsPerSample}><h3 className="ws-section-note">{t.toxinsPerSample}</h3><ToxinsPerSample buckets={buckets} /></section>}
      {intersections.length > 0 && (
        <PublicTableScroll label={t.combinations}>
            <thead><tr><th scope="col">{t.combination}</th><th scope="col">{t.samples}</th><th scope="col">{t.share}</th></tr></thead>
            <tbody>
              {intersections.map((row) => (
                <tr key={row.toxins.join('+')}>
                  <th scope="row">{row.toxins.join(' + ')}</th>
                  <td><PublicValue value={formatCount(locale, row.sample_count)} /></td>
                  <td><PublicValue value={formatPercent(locale, row.pct)} /></td>
                </tr>
              ))}
            </tbody>
          </PublicTableScroll>
      )}
    </div>
  )
}
