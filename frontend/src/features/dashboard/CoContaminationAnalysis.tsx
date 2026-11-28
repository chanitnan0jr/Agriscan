import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { twMerge as cn } from 'tailwind-merge'
import { useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import type { DashboardSections } from './dashboardApi'
import CoOccurrenceNetwork from './CoOccurrenceNetwork'
import ToxinDistributionChart from './ToxinDistributionChart'

type CoContamination = DashboardSections['co_contamination']
const heading = 'text-sm font-bold tracking-tight text-gfs-maroon dark:text-white'

export default function CoContaminationAnalysis({ data }: { data: CoContamination }) {
  const [expanded, setExpanded] = useState(true)
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  return (
    <section className="space-y-6 border-t border-gfs-maroon/10 pt-6">
      <h3>
        <button type="button" aria-controls="co-contamination-content" aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
          className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-sm text-start text-xl font-bold tracking-tight text-gfs-maroon dark:text-white">
          {t.coContamination}
          <ChevronDown className={cn('size-4 shrink-0 transition-transform motion-reduce:transition-none', !expanded && 'rotate-180')} />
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
    <div id="co-contamination-content" className="min-w-0 space-y-6">
      <dl className="grid grid-cols-3 divide-x divide-gfs-maroon/10 border-b border-gfs-maroon/10 pb-4">
        {metrics.map(({ label, value }) => (
          <div key={label} className="min-w-0 px-3 first:ps-0 last:pe-0 sm:px-5">
            <dt className="text-xs font-medium text-gfs-text-muted">{label}</dt>
            <dd className="mt-1 text-2xl font-extrabold tracking-tight text-gfs-maroon tabular-nums dark:text-gfs-gold">{value}</dd>
          </div>
        ))}
      </dl>

      <section aria-labelledby="dashboard-intersections" className="space-y-2">
        <h4 className={heading} id="dashboard-intersections">{t.intersections}</h4>
        <p className="text-xs font-medium text-gfs-text-secondary">
          {t.pair} · {summary.most_common_pair === 'None' ? t.none : summary.most_common_pair}
        </p>
        <IntersectionTable rows={intersections} number={number} />
      </section>

      <div className={cn('grid min-w-0 gap-5 border-t border-gfs-maroon/10 pt-5',
        network.links.length > 0 && 'lg:grid-cols-2')}>
        <section className="min-w-0 space-y-2">
          <h4 className={heading}>{t.network}</h4>
          <CoOccurrenceNetwork networkData={network} />
        </section>
        <section className="min-w-0 space-y-2">
          <h4 className={heading}>{t.toxinCount}</h4>
          <div className="h-64 max-w-3xl sm:h-72">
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
    <table aria-labelledby="dashboard-intersections" className="w-full table-fixed border-collapse text-sm">
      <thead className="border-b border-gfs-maroon/15 text-xs font-semibold text-gfs-text-muted">
        <tr>
          <th scope="col" className="py-2 text-start">{t.combination}</th>
          <th scope="col" className="w-16 py-2 text-end sm:w-24">{t.samples}</th>
          <th scope="col" className="w-16 py-2 text-end sm:w-24">{t.share}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-gfs-maroon/10">
        {rows.slice(0, 10).map(({ toxins, sample_count, pct }) => (
          <tr key={toxins.join('+')}>
            <th scope="row" className="py-2 pe-2 text-start font-medium wrap-break-word">{toxins.join(' + ')}</th>
            <td className="py-2 text-end tabular-nums">{number.format(sample_count)}</td>
            <td className="py-2 text-end font-semibold text-gfs-maroon tabular-nums dark:text-gfs-gold">{number.format(pct)}%</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
