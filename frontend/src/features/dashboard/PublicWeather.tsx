import { lazy, Suspense } from 'react'
import { formatDate } from '../../shared/i18n/date'
import { useLocale, type Locale } from '../../shared/i18n/locale'
import { StatStrip } from '../../shared/ui/StatStrip'
import type { PublicSnapshot } from './snapshotApi'
import { formatDecimal, publicCopy } from './publicCopy'
import { PublicTableScroll } from './PublicTableScroll'
import { PublicValue } from './PublicValue'

type Weather = PublicSnapshot['weather']
type Points = NonNullable<NonNullable<Weather>['data']>['points']

function WeatherChartUnavailable() {
  const { locale } = useLocale()
  return <p className="ws-section-note">{publicCopy[locale].weatherChartUnavailable}</p>
}

const PublicWeatherChart = lazy(() => import('./PublicWeatherChart').catch(() => ({ default: WeatherChartUnavailable })))

function Reading({ locale, value }: { locale: Locale; value: number | null }) {
  return <PublicValue value={formatDecimal(locale, value)} />
}

function DailyReadings({ points }: { points: Points }) {
  const { locale } = useLocale()
  const t = publicCopy[locale]
  return (
    <details className="public-weather-readings">
      <summary className="ws-control">{t.daily}<span className="ws-chevron" aria-hidden="true" /></summary>
      <PublicTableScroll label={t.daily}>
        <thead>
          <tr>
            <th scope="col">{t.date}</th><th scope="col">{t.temperature}</th><th scope="col">{t.humidity}</th>
            <th scope="col">{t.rain}</th><th scope="col">{t.soil}</th>
          </tr>
        </thead>
        <tbody>
          {points.map((point) => (
            <tr key={point.date}>
              <th scope="row">{formatDate(point.date)}</th>
              <td><Reading locale={locale} value={point.temperature_c} /></td>
              <td><Reading locale={locale} value={point.relative_humidity_pct} /></td>
              <td><Reading locale={locale} value={point.precipitation_mm_hour} /></td>
              <td><Reading locale={locale} value={point.soil_temperature_c} /></td>
            </tr>
          ))}
        </tbody>
      </PublicTableScroll>
    </details>
  )
}

export function PublicWeather({ weather }: { weather: Weather }) {
  const { locale } = useLocale()
  const t = publicCopy[locale]
  if (weather?.status !== 'fresh' && weather?.status !== 'stale') return <p className="ws-section-note">{t.weatherUnavailable}</p>
  const { location, summary, points } = weather.data
  const value = (reading: number | null) => <Reading locale={locale} value={reading} />
  return (
    <div className="ws-stack">
      <p className="ws-section-note">
        {t.location}: {location.label}
        {weather.status === 'stale' && <span className="ws-badge ms-2" data-tone="pending">{t.weatherCached}</span>}
      </p>
      <StatStrip stats={[
        { label: t.temperature, value: value(summary.temperature_c) },
        { label: t.humidity, value: value(summary.relative_humidity_pct) },
        { label: t.rain, value: value(summary.precipitation_mm_hour) },
        { label: t.soil, value: value(summary.soil_temperature_c) },
        { label: t.rainTotal, value: value(summary.precipitation_total_mm) },
      ]} />
      {points.length > 0 ? <>
        <Suspense fallback={<output className="public-weather-charts ws-section-note">{t.weatherLoading}</output>}>
          <PublicWeatherChart points={points} />
        </Suspense>
        <DailyReadings points={points} />
      </> : <p className="ws-section-note">{t.noData}</p>}
    </div>
  )
}
