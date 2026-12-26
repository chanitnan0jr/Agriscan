import { useLocale } from '../../shared/i18n/locale'
import type { DashboardSections } from './dashboardApi'
import { dashboardCopy } from './copy'
import { DashboardCard } from './DashboardCard'
import { isSmallGroup, riskDrivers, riskLevel } from './riskSummary'

type Commodity = DashboardSections['commodities']['distribution'][number]
const maxCommodities = 4
const maxRegions = 5

const byRate = (a: Commodity, b: Commodity) => b.positive_pct - a.positive_pct || b.positive_count - a.positive_count

export default function PublicHealthSummary({ sections }: { sections: DashboardSections }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const number = new Intl.NumberFormat(locale)
  // Groups of 5 or more first, as in topMycotoxins().
  const affectedCommodities = sections.commodities.distribution
    .toSorted((a, b) => Number(isSmallGroup(a.sample_count)) - Number(isSmallGroup(b.sample_count)) || byRate(a, b))
    .slice(0, maxCommodities)
  const shownRegions = sections.regional.regions.slice(0, maxRegions)
  const hasSmallGroup = affectedCommodities.some((row) => isSmallGroup(row.sample_count))
    || shownRegions.some((region) => isSmallGroup(region.sample_count))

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
            {shownRegions.map((region) => {
              const level = riskLevel(region.positive_pct)
              const small = isSmallGroup(region.sample_count)
              return (
                <li key={region.region}>
                  <span className="db-region-name">{region.region}</span>
                  <span className="db-region-meta">
                    <span className="db-level" data-level={level} data-small={small ? '' : undefined}>{t[`level_${level}`]}</span>
                    {small && <span className="dash-rank-hint">{t.smallGroupHint}</span>}
                    <span className="tabular-nums">{number.format(region.positive_count)} / {number.format(region.sample_count)}</span>
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      </div>
      {hasSmallGroup && <p className="db-sub-note mt-4">{t.smallGroupNote}</p>}
    </DashboardCard>
  )
}

function CommodityBar({ row, rank, number }: { row: Commodity; rank: number; number: Intl.NumberFormat }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const small = isSmallGroup(row.sample_count)
  return (
    <div>
      <div className="db-bar-label">
        <span>{row.commodity}</span>
        {small && <small className="dash-rank-hint">{t.smallGroupHint}</small>}
        <b>{number.format(row.positive_pct)}%</b>
      </div>
      <div className="db-bar"><i data-rank={rank} data-small={small ? '' : undefined} style={{ width: row.positive_pct + '%' }} /></div>
    </div>
  )
}
