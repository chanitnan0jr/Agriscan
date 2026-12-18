import { useState } from 'react'
import { formatDate } from '../../shared/i18n/date'
import { appCopy, useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import type { WeatherResponse } from './dashboardApi'
import { AlertCircle, ChevronDown, Loader2, MapPin } from 'lucide-react'
import { chartVar } from './chartColors'
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

type WeatherState = { status: 'pending' } | { status: 'error'; retry: () => void } | WeatherResponse
const metricConfig = [
  { key: 'temperature_c', unit: '°C', axis: 'temp', stroke: chartVar('air'), dash: '', weight: 2.5 },
  { key: 'relative_humidity_pct', unit: '%', axis: 'humidity', stroke: chartVar('humidity'), dash: '7 4', weight: 2 },
  { key: 'precipitation_mm_hour', unit: 'mm/h', axis: 'rain', stroke: chartVar('rain'), dash: '2 3', weight: 2 },
  { key: 'soil_temperature_c', unit: '°C', axis: 'temp', stroke: chartVar('soil'), dash: '', weight: 2 },
] as const

export default function EnvironmentalKinetics({ weather }: { weather: WeatherState }) {
  const [isOpen, setIsOpen] = useState(true)
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const data = weather.status === 'fresh' || weather.status === 'stale' ? weather.data : undefined

  return (
    <section className="ws-surface" aria-labelledby="dashboard-weather-title">
      <header className="ws-surface-body dash-section-head">
        <h2 id="dashboard-weather-title" className="ws-section-title">{t.weather}</h2>
        <div className="dash-badges">
          <WeatherBadges location={data?.location.label} stale={weather.status === 'stale'} />
          <button type="button" onClick={() => setIsOpen((open) => !open)} className="ws-control dash-collapse"
            aria-expanded={isOpen} aria-controls="environmental-analysis-content" aria-label={t.weather}>
            <ChevronDown aria-hidden="true" className="size-4" />
          </button>
        </div>
      </header>
      {isOpen && (
        <div id="environmental-analysis-content" className="ws-surface-body grid gap-5 border-t border-(--ws-border)">
          <WeatherContent weather={weather} />
        </div>
      )}
    </section>
  )
}

function WeatherBadges({ location, stale }: { location: string | undefined; stale: boolean }) {
  const { locale } = useLocale()
  return (
    <>
      <span className="ws-badge" data-tone="neutral">NASA POWER</span>
      {location && <span className="ws-badge" data-tone="neutral"><MapPin aria-hidden="true" className="size-3" />{location}</span>}
      {stale && <span className="ws-badge" data-tone="in_progress">{dashboardCopy[locale].weatherStale}</span>}
    </>
  )
}

function WeatherContent({ weather }: { weather: WeatherState }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  if (weather.status === 'pending') return (
    <output className="dash-loading">
      <Loader2 aria-hidden="true" className="ws-spinner size-5" />{appCopy[locale].loading}
    </output>
  )
  if (weather.status === 'error' || weather.status === 'unavailable') return (
    <div className="dash-note" data-tone="warning">
      <AlertCircle aria-hidden="true" className="size-5 shrink-0" />
      <p className="flex-1">{t.weatherUnavailable}</p>
      {weather.status === 'error' && <button type="button" className="ws-control" onClick={weather.retry}>{t.retry}</button>}
    </div>
  )
  return <WeatherReadings data={weather.data} />
}

function WeatherReadings({ data }: { data: NonNullable<WeatherResponse['data']> }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 })
  const format = (value: number | null, unit: string) => value === null ? '—' : number.format(value) + ' ' + unit
  const dates = data.points.map((point) => formatDate(point.date))
  const tick = { fontSize: 11, fill: 'var(--color-muted)' }
  return (
    <>
      <dl className="dash-metrics">
        {metricConfig.map((metric) => (
          <div key={metric.key}>
            <dt>{t[metric.key]}</dt>
            <dd>{format(data.summary[metric.key], metric.unit)}</dd>
          </div>
        ))}
      </dl>
      <div className="dash-chart">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data.points} accessibilityLayer margin={{ top: 10, right: 18, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={chartVar('grid')} />
            <XAxis dataKey="date" tickFormatter={formatDate} tick={tick} tickLine={false} axisLine={false} />
            <YAxis yAxisId="temp" width={42} unit="°" tick={tick} tickLine={false} axisLine={false} />
            <YAxis yAxisId="humidity" orientation="right" width={44} unit="%" tick={tick} tickLine={false} axisLine={false} />
            <YAxis yAxisId="rain" hide />
            <Tooltip labelFormatter={formatDate} contentStyle={{ borderRadius: 8, border: '1px solid var(--ws-border)', background: 'var(--color-surface)', color: 'var(--color-body)' }} />
            {metricConfig.map(({ key, axis, stroke, dash, weight }) => (
              <Line key={key} yAxisId={axis} type="monotone" dataKey={key} name={t[key]} stroke={stroke}
                strokeWidth={weight} strokeDasharray={dash} dot={false} isAnimationActive={false} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="dash-section-head text-muted">
        <span>{dates.length > 0 && `${dates[0]} – ${dates.at(-1)}`}</span>
        <span className="font-semibold text-body">{t.rainfallTotal} · {format(data.summary.precipitation_total_mm, 'mm')}</span>
      </div>
    </>
  )
}
