import { useLocale } from '../../shared/i18n/locale'
import type { DashboardSections } from './dashboardApi'
import { dashboardCopy } from './copy'
import { DashboardCard } from './DashboardCard'
import { riskDrivers, riskLevel } from './riskSummary'

type Commodity = DashboardSections['commodities']['distribution'][number]
const maxCommodities = 4
const maxRegions = 5

export default function PublicHealthSummary({ sections }: { sections: DashboardSections }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const number = new Intl.NumberFormat(locale)
  const affectedCommodities = sections.commodities.distribution
    .toSorted((a, b) => b.positive_pct - a.positive_pct || b.positive_count - a.positive_count)
    .slice(0, maxCommodities)

  return (
    <DashboardCard title={t.healthSummary} subtitle={t.healthSubtitle}
      actions={<span className="db-badge"><i aria-hidden="true" />{t.localSummary}</span>}>
      <div className="db-triple">
        <div className="db-col">
          <h3 className="db-col-title">{t.riskDrivers}</h3>
          <ul className="db-drivers">
            {riskDrivers(sections, t, number.format).map((sentence) => <li key={sentence}>{sentence}</li>)}
          </ul>
        </div>
        <div className="db-col">
          <h3 className="db-col-title">{t.affectedCommodities}</h3>
          <div className="db-commodities">
            {affectedCommodities.map((row, rank) => <CommodityBar key={row.commodity} row={row} rank={rank + 1} number={number} />)}
          </div>
        </div>
        <div className="db-col">
          <h3 className="db-col-title">{t.regionTotals}</h3>
          <ul className="db-regions">
            {sections.regional.regions.slice(0, maxRegions).map((region) => {
              const level = riskLevel(region.positive_pct)
              return (
                <li key={region.region}>
                  <span className="db-region-name">{region.region}</span>
                  <span className="db-region-meta">
                    <span className="db-level" data-level={level}>{t[`level_${level}`]}</span>
                    <span className="tabular-nums">{number.format(region.positive_count)} / {number.format(region.sample_count)}</span>
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      </div>
    </DashboardCard>
  )
}

function CommodityBar({ row, rank, number }: { row: Commodity; rank: number; number: Intl.NumberFormat }) {
  return (
    <div>
      <div className="db-bar-label">
        <span>{row.commodity}</span>
        <b>{number.format(row.positive_pct)}%</b>
      </div>
      <div className="db-bar"><i data-rank={rank} style={{ width: row.positive_pct + '%' }} /></div>
    </div>
  )
}
