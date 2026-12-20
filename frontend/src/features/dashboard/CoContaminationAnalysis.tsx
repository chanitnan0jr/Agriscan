import { useLocale } from '../../shared/i18n/locale'
import { ChartInfo } from './ChartInfo'
import { dashboardCopy } from './copy'
import type { DashboardSections } from './dashboardApi'
import CoOccurrenceNetwork from './CoOccurrenceNetwork'
import ToxinDistributionChart from './ToxinDistributionChart'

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

      <CommonCoOccurrences rows={intersections} number={number} />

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

function CommonCoOccurrences({ rows, number }: { rows: CoContamination['intersections']; number: Intl.NumberFormat }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const shown = rows.slice(0, 10)
  const topShare = shown.reduce((max, row) => Math.max(max, row.pct), 0)
  return (
    <section aria-labelledby="dashboard-common" className="db-common">
      <div>
        <h3 className="db-sub-title" id="dashboard-common">{t.commonTitle}</h3>
        <p className="db-sub-note">{t.commonNote}</p>
      </div>
      {shown.length === 0 ? <p className="db-empty">{t.unavailableSection}</p> : (
        <ol className="db-rank-grid">
          {shown.map(({ toxins, sample_count, pct }, index) => (
            <li key={toxins.join('+')} className="db-rank-card" title={number.format(sample_count) + ' ' + t.samplesInline}>
              <div className="db-rank-row">
                <span className="db-tag db-tag-sm">{t.rank.replace('{x}', number.format(index + 1))}</span>
                <b>{number.format(pct)}%</b>
              </div>
              <p className="db-rank-combo">{toxins.join(' + ')}<span className="sr-only"> ({number.format(sample_count)} {t.samplesInline})</span></p>
              <div className="db-bar" aria-hidden="true"><i style={{ width: (topShare === 0 ? 0 : 100 * pct / topShare) + '%' }} /></div>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
