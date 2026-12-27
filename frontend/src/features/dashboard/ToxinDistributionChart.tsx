import { Bar, BarChart, CartesianGrid, Cell, Label, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { chartTooltip, chartVar } from './chartColors'
import { useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import type { DashboardSections } from './dashboardApi'

const buckets = ['1', '2', '3', '4+'] as const
const tick = { fill: 'var(--color-muted)', fontSize: 11, fontWeight: 700 }
const axisTitle = { fontSize: 11, fontWeight: 500 }

export default function ToxinDistributionChart({ data }: { data: DashboardSections['co_contamination']['toxins_per_sample'] }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const total = buckets.reduce((sum, count) => sum + data[count], 0)
  const orderedData = buckets.map((count) => ({ count, pct: total === 0 ? 0 : Math.round(1000 * data[count] / total) / 10 }))
  const bucketLabel = (count: string) => (count === '1' ? t.toxinOne : t.toxinMany).replace('{x}', count)
  return (
    <div className="flex h-full w-full min-w-0 flex-col gap-3">
      <div className="db-legend db-legend-plain db-burden-legend">
        <span className="db-legend-title">{t.burdenLegend}</span>
        {buckets.map((bucket, index) => <span key={bucket}><i className="dash-swatch" data-rate={index + 1} />{bucket}</span>)}
      </div>
      <section className="min-h-0 flex-1" aria-label={t.burdenLabel}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={orderedData} margin={{ top: 10, right: 20, left: 10, bottom: 30 }} accessibilityLayer>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chartVar('grid')} />
            <XAxis dataKey="count" tick={tick} axisLine={false} tickLine={false} tickFormatter={bucketLabel}>
              <Label value={t.burdenX} offset={-20} position="insideBottom" fill="var(--color-muted)" style={axisTitle} />
            </XAxis>
            <YAxis domain={[0, 100]} tick={{ ...tick, fontSize: 10 }} axisLine={false} tickLine={false} unit="%">
              <Label value={t.burdenY} angle={-90} position="insideLeft" offset={0} fill="var(--color-muted)" style={{ ...axisTitle, textAnchor: 'middle' }} />
            </YAxis>
            <Tooltip {...chartTooltip} labelFormatter={(count) => bucketLabel(String(count))} />
            <Bar dataKey="pct" name={t.positive_samples} unit="%" radius={[12, 12, 0, 0]} maxBarSize={50} isAnimationActive={false}>
              {buckets.map((bucket, index) => <Cell key={bucket} fill={chartVar('rate-' + (index + 1))} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </section>
    </div>
  )
}
