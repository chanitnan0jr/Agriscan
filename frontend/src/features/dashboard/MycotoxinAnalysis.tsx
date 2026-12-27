import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell, Label } from 'recharts'
import { chartTooltip, chartVar, heatLegend, heatLevel } from './chartColors'
import { ChartInfo } from './ChartInfo'
import { isSmallGroup, riskLevel, topMycotoxins } from './riskSummary'
import { useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import type { DashboardSections } from './dashboardApi'

const gridStroke = chartVar('grid')
const axisStroke = chartVar('axis')
const tickFill = 'var(--color-muted)'
const labelFill = 'var(--color-body)'
const tick = { fontSize: 11, fontWeight: 700, fill: tickFill }
const axisLabel = { fontSize: 11, fontWeight: 700 }

export default function MycotoxinAnalysis({ toxins, commodities, heatmap }: Pick<DashboardSections, 'toxins' | 'commodities' | 'heatmap'>) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const mycotoxinBarData = topMycotoxins(toxins.distribution)
  const smallToxins = new Set(mycotoxinBarData.filter((entry) => isSmallGroup(entry.tested_count)).map((entry) => entry.toxin_code))
  const number = new Intl.NumberFormat(locale)
  const combinedData = commodities.distribution.map((item) => ({ ...item, undetected: item.sample_count - item.positive_count }))
  return (
    <div className="db-stack">
      <div className="db-charts">
        <div className="db-chart-col">
          <div className="db-sub-head"><h3 className="db-sub-title">{t.toxins}</h3><ChartInfo text={t.toxinsInfo} /></div>
          <section className="dash-chart" aria-label={t.toxins}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={mycotoxinBarData} accessibilityLayer layout="vertical" margin={{ left: 10, right: 30, top: 5, bottom: 30 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke={gridStroke} />
                <XAxis type="number" domain={[0, 100]} tick={{ ...tick, fontSize: 10, fontWeight: 600 }} axisLine={{ stroke: axisStroke }} unit="%">
                  <Label value={t.toxinRate} offset={-20} position="insideBottom" fill={labelFill} style={axisLabel} />
                </XAxis>
                <YAxis dataKey="toxin_code" type="category" tick={tick} axisLine={{ stroke: axisStroke }} width={68}
                  tickFormatter={(code: string) => smallToxins.has(code) ? code + ' *' : code} />
                <Tooltip {...chartTooltip} formatter={(value, _name, item) => [
                  `${value}% (${number.format(item.payload.positive_count)}/${number.format(item.payload.tested_count)})`, t.rate]} />
                <Bar dataKey="positive_pct" name={t.rate} isAnimationActive={false} radius={[0, 6, 6, 0]} maxBarSize={18}>
                  {mycotoxinBarData.map((entry) => (
                    <Cell key={entry.toxin_code} fill={chartVar('risk-' + riskLevel(entry.positive_pct))}
                      fillOpacity={smallToxins.has(entry.toxin_code) ? 0.4 : 1} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </section>
          <ul className="sr-only" aria-label={t.toxins}>
            {mycotoxinBarData.map((entry) => <li key={entry.toxin_code}>
              {entry.toxin_code}: {number.format(entry.positive_count)}/{number.format(entry.tested_count)} ({number.format(entry.positive_pct)}%)
            </li>)}
          </ul>
          {smallToxins.size > 0 && <p className="db-sub-note">* {t.smallGroupNote}</p>}
        </div>

        <div className="db-chart-col">
          <div className="db-sub-head"><h3 className="db-sub-title">{t.commodities}</h3><ChartInfo text={t.commoditiesInfo} /></div>
          <section className="dash-chart" aria-label={t.commodities}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={combinedData} accessibilityLayer margin={{ left: 10, right: 10, top: 5, bottom: 30 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                <XAxis dataKey="commodity" tick={tick} axisLine={{ stroke: axisStroke }} />
                <YAxis tick={{ ...tick, fontSize: 10, fontWeight: 600 }} axisLine={{ stroke: axisStroke }}>
                  <Label value={t.total_samples} angle={-90} position="insideLeft" offset={-5} fill={labelFill} style={{ ...axisLabel, textAnchor: 'middle' }} />
                </YAxis>
                <Tooltip {...chartTooltip} />
                <Bar dataKey="undetected" name={t.undetected} isAnimationActive={false} stackId="a" fill={chartVar('clear')} maxBarSize={32} />
                <Bar dataKey="positive_count" name={t.detected} isAnimationActive={false} stackId="a" fill={chartVar('risk-critical')} radius={[6, 6, 0, 0]} maxBarSize={32} />
              </BarChart>
            </ResponsiveContainer>
          </section>
        </div>
      </div>

      <Heatmap data={heatmap} />
    </div>
  )
}

function Heatmap({ data }: { data: DashboardSections['heatmap'] }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const number = new Intl.NumberFormat(locale)
  if (data.cells.length === 0) return <p className="db-empty">{t.unavailableSection}</p>
  const cellKey = (region: string, commodity: string) => JSON.stringify([region, commodity])
  const top = data.cells.filter((cell) => cell.positive_pct > 0 && !isSmallGroup(cell.sample_count)).toSorted((a, b) => b.positive_pct - a.positive_pct).slice(0, 3)
  const topKeys = new Set(top.map((cell) => cellKey(cell.region, cell.commodity)))
  const lookup = new Map(data.cells.map((cell) => [cellKey(cell.region, cell.commodity), cell]))

  return (
    <section className="db-heat" aria-label={t.heatmap}>
      <div className="db-sub-head db-sub-head-wrap">
        <div>
          <h3 className="db-sub-title">{t.heatmap}</h3>
          <p className="db-sub-note">{t.heatmapNote}</p>
          {data.cells.some((cell) => isSmallGroup(cell.sample_count)) && <p className="db-sub-note">{t.smallGroupNote}</p>}
        </div>
        <span className="db-tag db-tag-sm">{t.hotspots}</span>
      </div>
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex, jsx-a11y/prefer-tag-over-role -- Keyboard users scroll the heatmap inside its labelled card. */}
      <div className="db-heat-frame" role="group" aria-label={t.heatmap} tabIndex={0}>
        <table aria-label={t.heatmap} className="dash-heat-table">
          <thead>
            <tr><th scope="col">{t.region}</th>
              {data.commodities.map((commodity) => <th key={commodity} scope="col">{commodity}</th>)}
            </tr>
          </thead>
          <tbody>
            {data.regions.map((region) => (
              <tr key={region}>
                <th scope="row">{region}</th>
                {data.commodities.map((commodity) => {
                  const key = cellKey(region, commodity)
                  return <HeatCell key={commodity} cell={lookup.get(key)} hot={topKeys.has(key)} number={number} />
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="db-legend db-legend-plain">
        <span className="db-legend-title">{t.intensity}</span>
        {heatLegend.map((level) => <span key={level}><i className="dash-swatch" data-heat={heatLevel(level)} />{level}</span>)}
      </div>
    </section>
  )
}

function HeatCell({ cell, hot, number }: {
  cell: DashboardSections['heatmap']['cells'][number] | undefined
  hot: boolean
  number: Intl.NumberFormat
}) {
  const { locale } = useLocale()
  if (!cell) return <td><div className="dash-heat" data-heat="0">—</div></td>
  const small = isSmallGroup(cell.sample_count)
  return <td>
    <div className="dash-heat" data-heat={heatLevel(cell.positive_pct)} data-hot={hot ? '' : undefined} data-small={small ? '' : undefined}>
      {number.format(cell.positive_pct)}%{' '}
      <small>{number.format(cell.positive_count)}/{number.format(cell.sample_count)}{small && ' ' + dashboardCopy[locale].smallGroupHint}</small>
    </div>
  </td>
}
