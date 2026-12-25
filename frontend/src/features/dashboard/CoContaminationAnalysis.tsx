import { useLocale } from '../../shared/i18n/locale'
import { ChartInfo } from './ChartInfo'
import { dashboardCopy } from './copy'
import type { DashboardSections } from './dashboardApi'
import CoOccurrenceNetwork from './CoOccurrenceNetwork'
import ToxinDistributionChart from './ToxinDistributionChart'
import UpSetPlot from './UpSetPlot'

type CoContamination = DashboardSections['co_contamination']

export default function CoContaminationAnalysis({ data }: { data: CoContamination }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const number = new Intl.NumberFormat(locale)
  const average = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  const { summary, intersections, toxins_per_sample, network } = data
  const metrics = [
    { label: t.average, value: average.format(summary.avg_toxins_per_sample) },
    { label: t.two, value: number.format(summary.pct_two_plus) + '%' },
    { label: t.three, value: number.format(summary.pct_three_plus) + '%' },
  ]

  return (
    <section className="db-co" aria-label={t.coContamination}>
      <dl className="db-stats">
        {metrics.map(({ label, value }) => (
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
        ))}
      </dl>

      <UpSetPlot rows={intersections} />

      <div className="db-panels">
        <div className="db-chart-col">
          <div className="db-sub-head"><h3 className="db-sub-title">{t.network}</h3><ChartInfo text={t.networkInfo} /></div>
          <div className="db-panel"><CoOccurrenceNetwork networkData={network} /></div>
        </div>
        <div className="db-chart-col">
          <div className="db-sub-head"><h3 className="db-sub-title">{t.toxinCount}</h3><ChartInfo text={t.burdenInfo} /></div>
          <div className="db-panel db-panel-pad"><ToxinDistributionChart data={toxins_per_sample} /></div>
        </div>
      </div>
    </section>
  )
}
