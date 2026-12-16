import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import type { DashboardSections } from './dashboardApi'
import CoOccurrenceNetwork from './CoOccurrenceNetwork'
import ToxinDistributionChart from './ToxinDistributionChart'

type CoContamination = DashboardSections['co_contamination']

export default function CoContaminationAnalysis({ data }: { data: CoContamination }) {
  const [expanded, setExpanded] = useState(true)
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  return (
    <section className="ws-surface-body grid gap-5">
      <h3 className="ws-section-title">
        <button type="button" aria-controls="co-contamination-content" aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
          className="dash-section-head min-h-11 w-full cursor-pointer text-start">
          {t.coContamination}
          <ChevronDown aria-hidden="true" className={'size-4 shrink-0' + (expanded ? '' : ' rotate-180')} />
        </button>
      </h3>
      {expanded && <CoContaminationBody data={data} />}
    </section>
  )
}

function CoContaminationBody({ data }: { data: CoContamination }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const number = new Intl.NumberFormat(locale)
  const { summary, intersections, toxins_per_sample, network } = data
  const metrics = [
    { label: t.average, value: number.format(summary.avg_toxins_per_sample) },
    { label: t.two, value: number.format(summary.pct_two_plus) + '%' },
    { label: t.three, value: number.format(summary.pct_three_plus) + '%' },
  ]

  return (
    <div id="co-contamination-content" className="grid min-w-0 gap-5">
      <dl className="dash-metrics dash-metrics-3">
        {metrics.map(({ label, value }) => (
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
        ))}
      </dl>

      <section aria-labelledby="dashboard-intersections" className="grid gap-2">
        <h4 className="dash-h3" id="dashboard-intersections">{t.intersections}</h4>
        <p className="ws-section-note">{t.pair} · {summary.most_common_pair === 'None' ? t.none : summary.most_common_pair}</p>
        <IntersectionTable rows={intersections} number={number} />
      </section>

      <div className={'grid min-w-0 gap-5' + (network.links.length > 0 ? ' lg:grid-cols-2' : '')}>
        <section className="grid min-w-0 content-start gap-2">
          <h4 className="dash-h3">{t.network}</h4>
          <CoOccurrenceNetwork networkData={network} />
        </section>
        <section className="grid min-w-0 content-start gap-2">
          <h4 className="dash-h3">{t.toxinCount}</h4>
          <div className="dash-chart-sm max-w-3xl">
            <ToxinDistributionChart data={toxins_per_sample} />
          </div>
        </section>
      </div>
    </div>
  )
}

function IntersectionTable({ rows, number }: {
  rows: CoContamination['intersections']
  number: Intl.NumberFormat
}) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  if (rows.length === 0) return null

  return (
    <div className="ws-table-frame mt-0 rounded-lg border border-(--ws-border)">
      <table aria-labelledby="dashboard-intersections" className="ws-table">
        <thead>
          <tr>
            <th scope="col">{t.combination}</th>
            <th scope="col" className="text-end">{t.samples}</th>
            <th scope="col" className="text-end">{t.share}</th>
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, 10).map(({ toxins, sample_count, pct }) => (
            <tr key={toxins.join('+')}>
              <th scope="row" className="font-medium">{toxins.join(' + ')}</th>
              <td className="text-end tabular-nums">{number.format(sample_count)}</td>
              <td className="text-end font-semibold tabular-nums">{number.format(pct)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
