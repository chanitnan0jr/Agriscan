import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell, Label } from 'recharts'
import { twMerge as cn } from 'tailwind-merge'
import { useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import type { DashboardSections } from './dashboardApi'

const heatLevels = [15, 30, 50, 75, 95] as const
const gridStroke = 'var(--dashboard-chart-grid)'
const axisStroke = 'var(--dashboard-chart-axis)'

function intensityColor(value: number) {
  if (value > 75) return '#7a1f1f'
  if (value > 50) return '#a51931'
  if (value > 30) return '#b45309'
  if (value > 15) return '#ffc72c'
  return 'var(--color-gfs-thumb)'
}

function prevalenceColor(value: number) {
  if (value < 25) return '#10b981'
  if (value < 50) return '#ffc72c'
  if (value < 75) return '#ea580c'
  return '#ef4444'
}

export default function MycotoxinAnalysis({ toxins, commodities, heatmap }: Pick<DashboardSections, 'toxins' | 'commodities' | 'heatmap'>) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const mycotoxinBarData = toxins.distribution.slice(0, 10)
  const combinedData = commodities.distribution.map((item) => ({ ...item, undetected: item.sample_count - item.positive_count }))
  const tickFill = 'var(--color-gfs-text-muted)'
  const labelFill = 'var(--color-gfs-text-primary)'
  return (
    <div className="min-w-0 space-y-8">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 min-w-0">
        <div className="min-w-0 space-y-4 lg:pr-8">
          <div className="flex items-center justify-between">
            <div className="flex items-center">
              <h3 className="text-sm font-bold tracking-tight text-gfs-maroon dark:text-white">
                {t.toxins}
              </h3>
            </div>
          </div>
          <section className="h-72" aria-label={t.toxins}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={mycotoxinBarData} accessibilityLayer
                layout="vertical"
                margin={{ left: 10, right: 30, top: 5, bottom: 30 }}
              >
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke={gridStroke} />
                <XAxis
                  type="number"
                  domain={[0, 100]}
                  tick={{ fontSize: 10, fill: tickFill, fontWeight: 600 }}
                  axisLine={{ stroke: axisStroke }}
                  unit="%"
                >
                  <Label value={t.toxinRate} offset={-20} position="insideBottom" fill={labelFill} style={{ fontSize: 11, fontWeight: 700 }} />
                </XAxis>
                <YAxis
                  dataKey="toxin_code"
                  type="category"
                  tick={{ fontSize: 11, fill: tickFill, fontWeight: 700 }}
                  axisLine={{ stroke: axisStroke }}
                  width={60}
                />
                <Tooltip />
                <Bar dataKey="positive_pct" name={t.rate} unit="%" isAnimationActive={false} radius={[0, 6, 6, 0]} maxBarSize={18}>
                  {mycotoxinBarData.map((entry) => (
                    <Cell key={entry.toxin_code} fill={prevalenceColor(entry.positive_pct)} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </section>
        </div>

        <div className="min-w-0 space-y-4 lg:pl-8 lg:border-l lg:border-gfs-maroon/10">
          <div className="flex items-center justify-between">
            <div className="flex items-center">
              <h3 className="text-sm font-bold tracking-tight text-gfs-maroon dark:text-white">
                {t.commodities}
              </h3>
            </div>
          </div>
          <section className="h-72" aria-label={t.commodities}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={combinedData} accessibilityLayer
                margin={{ left: 10, right: 10, top: 5, bottom: 30 }}
              >
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                <XAxis
                  dataKey="commodity"
                  tick={{ fontSize: 11, fill: tickFill, fontWeight: 700 }}
                  axisLine={{ stroke: axisStroke }}
                />
                <YAxis
                  tick={{ fontSize: 10, fill: tickFill, fontWeight: 600 }}
                  axisLine={{ stroke: axisStroke }}
                >
                  <Label value={t.total_samples} angle={-90} position="insideLeft" offset={-5} fill={labelFill} style={{ fontSize: 11, fontWeight: 700, textAnchor: 'middle' }} />
                </YAxis>
                <Tooltip />
                <Bar dataKey="undetected" name={t.undetected} isAnimationActive={false} stackId="a" fill="#10b981" radius={[0, 0, 0, 0]} maxBarSize={32} />
                <Bar dataKey="positive_count" name={t.detected} isAnimationActive={false} stackId="a" fill="#7a1f1f" radius={[6, 6, 0, 0]} maxBarSize={32} />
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
  if (data.cells.length === 0) return <p className="rounded-xl border border-dashed border-gfs-maroon/20 p-8 text-center text-xs font-semibold text-gfs-text-muted">{t.unavailableSection}</p>
  const cellKey = (region: string, commodity: string) => JSON.stringify([region, commodity])
  const top = data.cells.filter((cell) => cell.positive_pct > 0).toSorted((a, b) => b.positive_pct - a.positive_pct).slice(0, 3)
  const topKeys = new Set(top.map((cell) => cellKey(cell.region, cell.commodity)))
  const lookup = new Map(data.cells.map((cell) => [cellKey(cell.region, cell.commodity), cell]))

  return (
    <section className="space-y-4 border-t border-gfs-maroon/10 pt-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold tracking-tight text-gfs-maroon dark:text-white">{t.heatmap}</h3>
        <span className="rounded-full border border-gfs-maroon/20 bg-gfs-maroon/10 px-2.5 py-1 text-[10px] font-bold text-gfs-maroon dark:bg-gfs-gold/20 dark:text-gfs-gold">{t.hotspots}</span>
      </div>
      <div className="overflow-x-auto rounded-xl border border-gfs-maroon/15 shadow-sm">
        <table aria-label={t.heatmap} className="w-full border-collapse text-center text-xs">
          <thead className="border-b border-gfs-maroon/15 bg-gfs-canvas/70 dark:bg-slate-800/80">
            <tr><th scope="col" className="p-3 text-start text-[11px] uppercase">{t.region}</th>
              {data.commodities.map((commodity) => <th key={commodity} scope="col" className="p-3">{commodity}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-gfs-maroon/10 bg-white font-semibold dark:bg-slate-900/40">
            {data.regions.map((region) => (
              <tr key={region} className="hover:bg-gfs-canvas/40 dark:hover:bg-slate-800/40">
                <th scope="row" className="p-3 text-start">{region}</th>
                {data.commodities.map((commodity) => {
                  const key = cellKey(region, commodity)
                  const cell = lookup.get(key)
                  return <HeatCell key={commodity} cell={cell} hot={topKeys.has(key)} number={number} />
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-4 border-t border-gfs-maroon/10 pt-4 text-xs font-bold text-gfs-text-muted">
        <span>{t.rate}</span>
        {heatLevels.map((level) => <span key={level} className="flex items-center gap-1.5">
          <span className="size-3 rounded" style={{ backgroundColor: intensityColor(level) }} />{level}%
        </span>)}
      </div>
    </section>
  )
}

function HeatCell({ cell, hot, number }: {
  cell: DashboardSections['heatmap']['cells'][number] | undefined
  hot: boolean
  number: Intl.NumberFormat
}) {
  if (!cell) return <td className="p-2.5 text-gfs-text-muted">—</td>
  return <td className="p-2.5">
    <div className={cn('flex h-9 min-w-max items-center justify-center gap-1 rounded-lg px-2 text-xs font-bold', hot && 'ring-2 ring-gfs-gold shadow-md')}
      style={{ backgroundColor: intensityColor(cell.positive_pct), color: cell.positive_pct > 30 ? '#fff' : undefined }}>
      {number.format(cell.positive_pct)}% <span className="font-medium">({number.format(cell.sample_count)})</span>
    </div>
  </td>
}
