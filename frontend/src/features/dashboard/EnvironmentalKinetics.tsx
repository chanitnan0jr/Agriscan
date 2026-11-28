import { useState } from 'react'
import { appCopy, useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import type { WeatherResponse } from './dashboardApi'
import { AlertCircle, ChevronDown, CloudRain, Droplets, Loader2, MapPin, Thermometer, Waves } from 'lucide-react'
import { twMerge as cn } from 'tailwind-merge'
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
  { key: 'temperature_c', unit: '°C', icon: Thermometer, axis: 'temp', stroke: 'var(--dashboard-air-line)', dash: '', weight: 2.5 },
  { key: 'relative_humidity_pct', unit: '%', icon: Droplets, axis: 'humidity', stroke: '#0284c7', dash: '7 4', weight: 2 },
  { key: 'precipitation_mm_hour', unit: 'mm/h', icon: CloudRain, axis: 'rain', stroke: '#2563eb', dash: '2 3', weight: 2 },
  { key: 'soil_temperature_c', unit: '°C', icon: Waves, axis: 'temp', stroke: '#ffc72c', dash: '', weight: 2 },
] as const

export default function EnvironmentalKinetics({ weather }: { weather: WeatherState }) {
  const [isOpen, setIsOpen] = useState(true)
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const data = weather.status === 'fresh' || weather.status === 'stale' ? weather.data : undefined

  return (
    <section className="overflow-hidden relative border border-gfs-maroon/15 dark:border-white/10 bg-white dark:bg-slate-900/80 rounded-gfs-card shadow-gfs-card font-sans">
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 border-b border-gfs-maroon/10 bg-white px-6 pt-5 pb-4 md:grid-cols-[minmax(0,1fr)_auto_auto] dark:border-white/10 dark:bg-slate-900">
        <div className="flex items-center gap-3">
          <div className="h-6 w-1.5 shrink-0 rounded-full bg-gfs-gold" />
          <h2 className="text-xl font-bold tracking-tight text-gfs-maroon dark:text-white">{t.weather}</h2>
        </div>
        <WeatherBadges location={data?.location.label} stale={weather.status === 'stale'} />
        <button type="button" onClick={() => setIsOpen((open) => !open)}
          aria-expanded={isOpen} aria-controls="environmental-analysis-content" aria-label={t.weather}
          className="col-start-2 row-start-1 grid size-11 cursor-pointer place-items-center rounded-xl border border-gfs-maroon/20 bg-gfs-canvas text-gfs-maroon transition-colors hover:bg-gfs-maroon hover:text-white md:col-start-3 dark:bg-white/10 dark:text-gfs-gold">
          <ChevronDown className={cn('size-4 transition-transform', !isOpen && 'rotate-180')} />
        </button>
      </header>
      {isOpen && (
        <div id="environmental-analysis-content" className="space-y-6 p-4 sm:p-6">
          <WeatherContent weather={weather} />
        </div>
      )}
    </section>
  )
}

function WeatherBadges({ location, stale }: { location: string | undefined; stale: boolean }) {
  const { locale } = useLocale()
  const badge = 'rounded-full border border-gfs-maroon/20 bg-gfs-maroon/5 px-3 py-1 text-gfs-maroon dark:bg-white/5 dark:text-gfs-gold'
  return (
    <div className="col-span-2 row-start-2 flex flex-wrap items-center gap-2 text-xs font-bold md:col-span-1 md:col-start-2 md:row-start-1">
      <span className={badge}>NASA POWER</span>
      {location && <span className={badge + ' inline-flex items-center gap-1.5'}><MapPin className="size-3" />{location}</span>}
      {stale && <span className={badge}>{dashboardCopy[locale].weatherStale}</span>}
    </div>
  )
}

function WeatherContent({ weather }: { weather: WeatherState }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  if (weather.status === 'pending') return (
    <output className="h-64 flex items-center justify-center gap-2 text-gfs-text-muted">
      <Loader2 aria-hidden="true" className="size-6 animate-spin text-gfs-maroon motion-reduce:animate-none dark:text-gfs-gold" />
      {appCopy[locale].loading}
    </output>
  )
  if (weather.status === 'error' || weather.status === 'unavailable') return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-s-2 border-amber-400 bg-amber-50/70 px-4 py-2 text-sm text-amber-900 dark:bg-amber-950/25 dark:text-amber-200">
      <AlertCircle aria-hidden="true" className="size-5 shrink-0" />
      <p className="flex-1 font-medium">{t.weatherUnavailable}</p>
      {weather.status === 'error' && <button type="button" className="dash-control" onClick={weather.retry}>{t.retry}</button>}
    </div>
  )
  return <WeatherReadings data={weather.data} />
}

function WeatherReadings({ data }: { data: NonNullable<WeatherResponse['data']> }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 })
  const format = (value: number | null, unit: string) => value === null ? '—' : number.format(value) + ' ' + unit
  const first = data.points[0]?.date
  return (
    <>
    <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-gfs-maroon/10 pb-4 border-b border-gfs-maroon/10">
      {metricConfig.map((metric, idx) => {
        const Icon = metric.icon
        return (
          <div key={metric.key} className={cn("py-2 sm:py-0", idx > 0 && "sm:pl-5", idx < 3 && "sm:pr-5")}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-gfs-text-muted">{t[metric.key]}</span>
              <Icon aria-hidden="true" className="size-3.5 shrink-0" style={{ color: metric.stroke }} />
            </div>
            <p className="mt-1 text-2xl font-extrabold tracking-tight text-gfs-maroon dark:text-gfs-gold">{format(data.summary[metric.key], metric.unit)}</p>
          </div>
        )
      })}
    </div>

    <div className="h-72">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data.points} accessibilityLayer margin={{ top: 10, right: 18, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(122,31,31,0.08)" />
          <XAxis dataKey="date" tick={{ fontSize: 10, fill: 'var(--color-gfs-text-muted)' }} tickLine={false} axisLine={false} />
          <YAxis yAxisId="temp" width={42} unit="°" tick={{ fontSize: 10, fill: 'var(--color-gfs-text-muted)' }} tickLine={false} axisLine={false} />
          <YAxis yAxisId="humidity" orientation="right" width={44} unit="%" tick={{ fontSize: 10, fill: 'var(--color-gfs-text-muted)' }} tickLine={false} axisLine={false} />
          <YAxis yAxisId="rain" hide />
          <Tooltip
            contentStyle={{
              borderRadius: 14,
              border: '1px solid rgba(122,31,31,0.2)',
              background: 'var(--color-surface)',
              boxShadow: '0 4px 14px rgba(0,0,0,0.08)',
              color: 'var(--color-gfs-text-primary)',
            }}
          />
          {metricConfig.map(({ key, axis, stroke, dash, weight }) => (
            <Line key={key} yAxisId={axis} type="monotone" dataKey={key} name={t[key]} stroke={stroke}
              strokeWidth={weight} strokeDasharray={dash} dot={false} isAnimationActive={false} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>

    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gfs-maroon/10 pt-4 text-xs font-medium text-gfs-text-muted">
      <span>
        {first && <>{first} – {data.points.at(-1)?.date}</>}
      </span>
      <span className="font-bold text-gfs-text-primary dark:text-white">{t.rainfallTotal} · {format(data.summary.precipitation_total_mm, 'mm')}</span>
    </div>
    </>
  )
}
