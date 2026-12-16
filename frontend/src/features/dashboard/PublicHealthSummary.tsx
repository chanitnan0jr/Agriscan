import { useLocale } from '../../shared/i18n/locale'
import type { DashboardSections } from './dashboardApi'
import { dashboardCopy } from './copy'
import { rateLevel } from './chartColors'

type Commodity = DashboardSections['commodities']['distribution'][number]

export default function PublicHealthSummary({ sections }: { sections: DashboardSections }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const number = new Intl.NumberFormat(locale)
  const { kpis, regional, commodities } = sections
  const detectionSignals = [
    [t.positive_samples, number.format(kpis.positive_samples)],
    [t.positive_pct, number.format(kpis.positive_pct) + '%'],
    [t.active_toxins_detected, number.format(kpis.active_toxins_detected)],
  ]
  const affectedCommodities = commodities.distribution
    .toSorted((a, b) => b.positive_pct - a.positive_pct || b.positive_count - a.positive_count)
    .slice(0, 3)

  return (
    <section aria-label={t.healthSummary} className="ws-surface">
      <header className="ws-surface-body dash-section-head">
        <div>
          <h2 className="ws-section-title">{t.healthSummary}</h2>
          <p className="ws-section-note">{t.healthSubtitle}</p>
        </div>
        <span className="ws-badge" data-tone="neutral">{t.localSummary}</span>
      </header>
      <div className="ws-surface-body dash-triple">
        <div className="grid content-start gap-3">
          <h3 className="dash-h3">{t.detectionSignals}</h3>
          <dl className="grid gap-2">
            {detectionSignals.map(([label, value]) => (
              <div key={label} className="flex items-baseline justify-between gap-3">
                <dt className="text-muted">{label}</dt>
                <dd className="font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="grid content-start gap-3">
          <h3 className="dash-h3">{t.affectedCommodities}</h3>
          {affectedCommodities.map((row) => <CommodityBar key={row.commodity} row={row} number={number} />)}
        </div>
        <div className="grid content-start gap-3">
          <h3 className="dash-h3">{t.regionTotals}</h3>
          <dl className="grid gap-2">
            {regional.regions.slice(0, 5).map((region) => (
              <div key={region.region} className="flex items-baseline justify-between gap-3">
                <dt>{region.region}</dt>
                <dd className="font-semibold tabular-nums">{number.format(region.positive_count)} / {number.format(region.sample_count)}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  )
}

function CommodityBar({ row, number }: { row: Commodity; number: Intl.NumberFormat }) {
  const rate = row.positive_pct
  return (
    <div className="grid gap-1">
      <div className="flex items-baseline justify-between gap-3">
        <span>{row.commodity}</span>
        <span className="font-semibold tabular-nums">{number.format(rate)}%</span>
      </div>
      <div className="dash-bar"><i data-rate={rateLevel(rate)} style={{ width: rate + '%' }} /></div>
    </div>
  )
}
