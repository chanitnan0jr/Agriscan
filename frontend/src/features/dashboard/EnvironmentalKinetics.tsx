import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { formatDate } from '../../shared/i18n/date'
import { appCopy, useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import { weatherQueryOptions, type DashboardScope, type WeatherResponse } from './dashboardApi'
import { AlertCircle, ChevronDown, CloudRain, Droplets, Loader2, MapPin, Thermometer, Waves } from 'lucide-react'
import { chartVar } from './chartColors'
import { DashboardCard } from './DashboardCard'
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
  { key: 'temperature_c', unit: '°C', axis: 'temp', stroke: chartVar('air'), dash: '', weight: 2.5, Icon: Thermometer },
  { key: 'relative_humidity_pct', unit: '%', axis: 'humidity', stroke: chartVar('humidity'), dash: '7 4', weight: 2, Icon: Droplets },
  { key: 'precipitation_mm_hour', unit: 'mm/h', axis: 'rain', stroke: chartVar('rain'), dash: '2 3', weight: 2, Icon: CloudRain },
  { key: 'soil_temperature_c', unit: '°C', axis: 'temp', stroke: chartVar('soil'), dash: '', weight: 2, Icon: Waves },
] as const

export function WeatherPanel({ query, scope, token }: { query: string; scope: DashboardScope; token: string }) {
  const result = useQuery(weatherQueryOptions(query, scope, token))

  if (result.isPending) return <EnvironmentalKinetics weather={{ status: 'pending' }} />
  if (result.isError) return <EnvironmentalKinetics weather={{ status: 'error', retry: () => { void result.refetch() } }} />
  return <EnvironmentalKinetics weather={result.data} />
}

export default function EnvironmentalKinetics({ weather }: { weather: WeatherState }) {
  const [isOpen, setIsOpen] = useState(true)
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const data = weather.status === 'fresh' || weather.status === 'stale' ? weather.data : undefined

  const actions = (
    <>
      <WeatherBadges location={data?.location.label} stale={weather.status === 'stale'} />
      <button type="button" onClick={() => setIsOpen((open) => !open)} className="ws-control db-icon-btn dash-collapse"
        aria-expanded={isOpen} aria-controls="environmental-analysis-content" aria-label={t.weather}>
        <ChevronDown aria-hidden="true" className="size-4" />
      </button>
    </>
  )

  return (
    <DashboardCard title={t.weather} actions={actions} flush={!isOpen}>
      {isOpen && <div id="environmental-analysis-content" className="grid gap-6"><WeatherContent weather={weather} /></div>}
    </DashboardCard>
  )
}

function WeatherBadges({ location, stale }: { location: string | undefined; stale: boolean }) {
  const { locale } = useLocale()
  return (
    <>
      <span className="db-tag">NASA POWER</span>
      {location && <span className="db-tag"><MapPin aria-hidden="true" className="size-3" />{location}</span>}
      {stale && <span className="db-tag">{dashboardCopy[locale].weatherStale}</span>}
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

/** The API window (with its cap) when present, else the first and last reading dates. */
function windowText(data: NonNullable<WeatherResponse['data']>, dates: readonly string[], capped: string) {
  if (!data.window) return dates.length > 0 ? `${dates[0]} – ${dates.at(-1)}` : ''
  const range = `${formatDate(data.window.start)} – ${formatDate(data.window.end)}`
  return data.window.capped ? `${range} · ${capped.replace('{x}', String(data.window.max_days))}` : range
}

function WeatherReadings({ data }: { data: NonNullable<WeatherResponse['data']> }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 })
  const format = (value: number | null, unit: string) => value === null ? '—' : number.format(value) + ' ' + unit
  const dates = data.points.map((point) => formatDate(point.date))
  const tick = { fontSize: 10, fill: 'var(--color-muted)' }
  return (
    <>
      <dl className="db-metrics">
        {metricConfig.map(({ key, unit, Icon }) => (
          <div key={key} data-metric={key}>
            <dt><span>{t[key]}</span><Icon aria-hidden="true" className="size-3.5" /></dt>
            <dd>{format(data.summary[key], unit)}</dd>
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
            <Tooltip labelFormatter={(label) => formatDate(String(label))} contentStyle={{ borderRadius: 14, border: '1px solid var(--db-card-border)', background: 'var(--color-surface)', color: 'var(--color-body)', boxShadow: 'var(--db-card-shadow)' }} />
            {metricConfig.map(({ key, axis, stroke, dash, weight }) => (
              <Line key={key} yAxisId={axis} type="monotone" dataKey={key} name={t[key]} stroke={stroke}
                strokeWidth={weight} strokeDasharray={dash} dot={false} isAnimationActive={false} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="db-env-foot">
        <span>{windowText(data, dates, t.weatherCapped)}</span>
        <strong>{t.rainfallTotal}: {format(data.summary.precipitation_total_mm, 'mm')}</strong>
      </div>
    </>
  )
}
