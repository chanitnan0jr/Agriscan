import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { chartVar } from './chartColors'
import { useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import type { DashboardSections } from './dashboardApi'

const buckets = ['1', '2', '3', '4+'] as const

export default function ToxinDistributionChart({ data }: { data: DashboardSections['co_contamination']['toxins_per_sample'] }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const total = buckets.reduce((sum, count) => sum + data[count], 0)
  const orderedData = buckets.map((count) => ({ count, pct: total === 0 ? 0 : Math.round(1000 * data[count] / total) / 10 }))
  const stroke = 'var(--color-muted)'
  return (
    <div className="flex h-full w-full min-w-0 flex-col gap-3">
      <div className="dash-legend">
        <span>{t.positive_samples} · %</span>
        {buckets.map((bucket, index) => <span key={bucket}><i className="dash-swatch" data-rate={index + 1} />{bucket}</span>)}
      </div>
      <section className="min-h-0 flex-1" aria-label={t.toxinCount}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={orderedData} margin={{ top: 10, right: 20, left: 0, bottom: 10 }} accessibilityLayer>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chartVar('grid')} />
            <XAxis dataKey="count" tick={{ fill: stroke, fontSize: 11 }} />
            <YAxis domain={[0, 100]} tick={{ fill: stroke, fontSize: 11 }} unit="%" />
            <Tooltip />
            <Bar dataKey="pct" name={t.positive_samples} unit="%" radius={[4, 4, 0, 0]} maxBarSize={48} isAnimationActive={false}>
              {buckets.map((bucket, index) => <Cell key={bucket} fill={chartVar('rate-' + (index + 1))} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </section>
    </div>
  )
}
