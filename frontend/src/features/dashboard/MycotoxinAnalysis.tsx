import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell, Label } from 'recharts'
import { chartVar, heatLegend, heatLevel, rateLevel } from './chartColors'
import { useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import type { DashboardSections } from './dashboardApi'

const gridStroke = chartVar('grid')
const axisStroke = chartVar('axis')

export default function MycotoxinAnalysis({ toxins, commodities, heatmap }: Pick<DashboardSections, 'toxins' | 'commodities' | 'heatmap'>) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const mycotoxinBarData = toxins.distribution.slice(0, 10)
  const combinedData = commodities.distribution.map((item) => ({ ...item, undetected: item.sample_count - item.positive_count }))
  const tickFill = 'var(--color-muted)'
  const labelFill = 'var(--color-body)'
  return (
    <>
      <div className="ws-surface-body dash-split">
        <div className="min-w-0 grid content-start gap-3">
          <h3 className="dash-h3">{t.toxins}</h3>
          <section className="dash-chart" aria-label={t.toxins}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={mycotoxinBarData} accessibilityLayer layout="vertical" margin={{ left: 10, right: 30, top: 5, bottom: 30 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke={gridStroke} />
                <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11, fill: tickFill }} axisLine={{ stroke: axisStroke }} unit="%">
                  <Label value={t.toxinRate} offset={-20} position="insideBottom" fill={labelFill} style={{ fontSize: 11 }} />
                </XAxis>
                <YAxis dataKey="toxin_code" type="category" tick={{ fontSize: 11, fill: tickFill }} axisLine={{ stroke: axisStroke }} width={60} />
                <Tooltip />
                <Bar dataKey="positive_pct" name={t.rate} unit="%" isAnimationActive={false} radius={[0, 4, 4, 0]} maxBarSize={18}>
                  {mycotoxinBarData.map((entry) => (
                    <Cell key={entry.toxin_code} fill={chartVar('rate-' + rateLevel(entry.positive_pct))} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </section>
        </div>

        <div className="min-w-0 grid content-start gap-3">
          <h3 className="dash-h3">{t.commodities}</h3>
          <section className="dash-chart" aria-label={t.commodities}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={combinedData} accessibilityLayer margin={{ left: 10, right: 10, top: 5, bottom: 30 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                <XAxis dataKey="commodity" tick={{ fontSize: 11, fill: tickFill }} axisLine={{ stroke: axisStroke }} />
                <YAxis tick={{ fontSize: 11, fill: tickFill }} axisLine={{ stroke: axisStroke }}>
                  <Label value={t.total_samples} angle={-90} position="insideLeft" offset={-5} fill={labelFill} style={{ fontSize: 11, textAnchor: 'middle' }} />
                </YAxis>
                <Tooltip />
                <Bar dataKey="undetected" name={t.undetected} isAnimationActive={false} stackId="a" fill={chartVar('clear')} maxBarSize={32} />
                <Bar dataKey="positive_count" name={t.detected} isAnimationActive={false} stackId="a" fill={chartVar('detected')} radius={[4, 4, 0, 0]} maxBarSize={32} />
              </BarChart>
            </ResponsiveContainer>
          </section>
        </div>
      </div>

      <Heatmap data={heatmap} />
    </>
  )
}

function Heatmap({ data }: { data: DashboardSections['heatmap'] }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const number = new Intl.NumberFormat(locale)
  if (data.cells.length === 0) return <p className="ws-surface-body text-muted">{t.unavailableSection}</p>
  const cellKey = (region: string, commodity: string) => JSON.stringify([region, commodity])
  const top = data.cells.filter((cell) => cell.positive_pct > 0).toSorted((a, b) => b.positive_pct - a.positive_pct).slice(0, 3)
  const topKeys = new Set(top.map((cell) => cellKey(cell.region, cell.commodity)))
  const lookup = new Map(data.cells.map((cell) => [cellKey(cell.region, cell.commodity), cell]))

  return (
    <section className="ws-surface-body grid gap-3">
      <div className="dash-section-head">
        <h3 className="dash-h3">{t.heatmap}</h3>
        <span className="ws-section-note">{t.hotspots}</span>
      </div>
      <div className="ws-table-frame mt-0 rounded-lg border border-(--ws-border)">
        <section className="ws-table-scroll" aria-label={t.heatmap}>
          <table aria-label={t.heatmap} className="ws-table dash-heat-table">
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
        </section>
      </div>
      <div className="dash-legend">
        <span>{t.rate}</span>
        {heatLegend.map((level) => <span key={level}><i className="dash-swatch" data-heat={heatLevel(level)} />{level}%</span>)}
      </div>
    </section>
  )
}

function HeatCell({ cell, hot, number }: {
  cell: DashboardSections['heatmap']['cells'][number] | undefined
  hot: boolean
  number: Intl.NumberFormat
}) {
  if (!cell) return <td className="text-muted">—</td>
  return <td>
    <div className="dash-heat" data-heat={heatLevel(cell.positive_pct)} data-hot={hot ? '' : undefined}>
      {number.format(cell.positive_pct)}% <span className="font-normal">({number.format(cell.sample_count)})</span>
    </div>
  </td>
}
