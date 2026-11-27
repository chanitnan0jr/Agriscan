import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import type { DashboardSections } from './dashboardApi'

const buckets = ['1', '2', '3', '4+'] as const
const colors = ['#10b981', '#ffc72c', '#ea580c', '#7a1f1f'] as const

export default function ToxinDistributionChart({ data }: { data: DashboardSections['co_contamination']['toxins_per_sample'] }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const total = buckets.reduce((sum, count) => sum + data[count], 0)
  const orderedData = buckets.map((count) => ({ count, pct: total === 0 ? 0 : Math.round(1000 * data[count] / total) / 10 }))
  const stroke = 'var(--color-gfs-text-muted)'
  return (
    <div className="flex h-full w-full min-w-0 flex-col">
      <div className="mb-6 flex flex-wrap items-center gap-4 text-[10px] font-bold text-gfs-text-muted">
        <span>{t.positive_samples} · %</span>
        {buckets.map((bucket, index) => <div key={bucket} className="flex items-center gap-1">
          <span className="size-3 rounded-sm" style={{ backgroundColor: colors[index] }} />{bucket}
        </div>)}
      </div>
      <section className="min-h-0 flex-1" aria-label={t.toxinCount}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={orderedData} margin={{ top: 20, right: 20, left: 0, bottom: 20 }} accessibilityLayer>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--dashboard-chart-grid)" />
            <XAxis dataKey="count" tick={{ fill: stroke, fontSize: 11 }} />
            <YAxis domain={[0, 100]} tick={{ fill: stroke, fontSize: 10 }} unit="%" />
            <Tooltip />
            <Bar dataKey="pct" name={t.positive_samples} unit="%" radius={[6, 6, 0, 0]} maxBarSize={48} isAnimationActive={false}>
              {buckets.map((bucket, index) => <Cell key={bucket} fill={colors[index]} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </section>
    </div>
  )
}
