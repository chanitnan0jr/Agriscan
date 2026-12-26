import { StatStrip } from '../../shared/ui/StatStrip'
import { useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import type { PublicSnapshot } from './snapshotApi'
import { formatCount, formatDecimal, formatPercent, publicCopy } from './publicCopy'
import { PublicTableScroll } from './PublicTableScroll'
import { PublicValue } from './PublicValue'

type CoContamination = PublicSnapshot['sections']['co_contamination']

function ToxinsPerSample({ buckets }: { buckets: CoContamination['toxins_per_sample'] }) {
  const { locale } = useLocale()
  const t = publicCopy[locale]
  const rows: readonly (readonly [string, number])[] = [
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
  const pair = summary.most_common_pair === 'None' ? dashboardCopy[locale].noneDetected : summary.most_common_pair
  return (
    <div className="ws-stack">
      <StatStrip stats={[
        { label: t.avgToxins, value: <PublicValue value={formatDecimal(locale, summary.avg_toxins_per_sample)} /> },
        { label: t.twoPlus, value: <PublicValue value={formatPercent(locale, summary.pct_two_plus)} /> },
        { label: t.threePlus, value: <PublicValue value={formatPercent(locale, summary.pct_three_plus)} /> },
        { label: t.commonPair, value: <span className="public-pair"><PublicValue value={pair} /></span> },
      ]} />
      <section aria-label={t.toxinsPerSample}><h3 className="ws-section-note">{t.toxinsPerSample}</h3><ToxinsPerSample buckets={buckets} /></section>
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
