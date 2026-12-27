import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { formatDate } from '../../shared/i18n/date'
import { useLocale } from '../../shared/i18n/locale'
import { chartVar } from './chartColors'
import type { WeatherResponse } from './dashboardApi'
import { publicCopy } from './publicCopy'
import { weatherSeries } from './weatherSeries'

type Point = NonNullable<WeatherResponse['data']>['points'][number]
type PlotPoint = Omit<Point, 'date'> & { day: number }

const seriesGroups = [
  [{ ...weatherSeries.air, label: 'temperature' }, { ...weatherSeries.soil, label: 'soil' }],
  [{ ...weatherSeries.humidity, label: 'humidity' }],
  [{ ...weatherSeries.rain, label: 'rain' }],
] as const
type SeriesGroup = (typeof seriesGroups)[number]

const dayMs = 86_400_000
const missing = { temperature_c: null, relative_humidity_pct: null, precipitation_mm_hour: null, soil_temperature_c: null }
const axisTick = { fontSize: 10, fill: 'var(--color-muted)' }
const dot = { r: 2.5, fill: 'var(--color-surface)', strokeDasharray: 'none' }
const activeDot = { stroke: 'var(--color-surface)' }
const readingDomain = ['auto', 'auto'] as const
const rainDomain = [0, 'auto'] as const
const cursor = { stroke: chartVar('outline') }
const tooltipStyle = { background: 'var(--color-surface)', border: '1px solid var(--ws-border)', borderRadius: 8, color: 'var(--color-body)' }
const tooltipText = { color: 'var(--color-body)' }

function plotData(points: readonly Point[]) {
  const ticks = points.map(({ date, ...readings }) => ({ ...readings, day: Date.parse(date) / dayMs }))
    .sort((a, b) => a.day - b.day)
  const data: PlotPoint[] = []
  for (const point of ticks) {
    const previous = data.at(-1)
    // One empty point breaks every line over a gap, regardless of how many days are absent.
    if (previous && point.day - previous.day > 1) data.push({ ...missing, day: previous.day + 1 })
    data.push(point)
  }
  return { data, ticks: ticks.map(({ day }) => day) }
}

const displayDay = (day: number) => formatDate(new Date(day * dayMs).toISOString().slice(0, 10))

function WeatherPlot({ series, data, ticks }: { series: SeriesGroup; data: PlotPoint[]; ticks: number[] }) {
  const { locale } = useLocale()
  const t = publicCopy[locale]
  return (
    <figure className="public-weather-panel" aria-label={series.map(({ label }) => t[label]).join(', ')}>
      <figcaption className="public-weather-legend">
        {series.map(({ key, label, stroke, dash }) => (
          <span key={key}><i aria-hidden="true" style={{ borderColor: stroke, borderTopStyle: dash ? 'dashed' : 'solid' }} />{t[label]}</span>
        ))}
      </figcaption>
      <div className="public-weather-plot">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} accessibilityLayer margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
            <CartesianGrid stroke={chartVar('grid')} strokeDasharray="3 3" />
            <XAxis dataKey="day" type="number" domain={['dataMin', 'dataMax']} ticks={ticks} interval="preserveStartEnd"
              tickFormatter={(day: number) => displayDay(day).slice(0, 5)} tick={axisTick} tickLine={false} axisLine={false} />
            <YAxis domain={series[0].axis === 'rain' ? rainDomain : readingDomain} width="auto" tick={axisTick} tickLine={false} axisLine={false} />
            <Tooltip labelFormatter={(day) => displayDay(Number(day))} contentStyle={tooltipStyle} itemStyle={tooltipText} cursor={cursor} />
            {series.map(({ key, label, stroke, dash, weight }) => (
              <Line key={key} dataKey={key} name={t[label]} stroke={stroke} strokeWidth={weight} strokeDasharray={dash}
                dot={dot} activeDot={activeDot} connectNulls={false} isAnimationActive={false} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </figure>
  )
}

export default function PublicWeatherChart({ points }: { points: readonly Point[] }) {
  const { data, ticks } = plotData(points)
  return (
    <div className="public-weather-charts">
      {seriesGroups.map((series) => <WeatherPlot key={series[0].key} series={series} data={data} ticks={ticks} />)}
    </div>
  )
}
