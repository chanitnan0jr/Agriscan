import { formatDate } from '../../shared/i18n/date'
import { useLocale } from '../../shared/i18n/locale'
import { StatStrip } from '../../shared/ui/StatStrip'
import type { PublicSnapshot } from './snapshotApi'
import { formatDecimal, publicCopy } from './publicCopy'
import { PublicTableScroll } from './PublicTableScroll'
import { PublicValue } from './PublicValue'

type Weather = PublicSnapshot['weather']

export function PublicWeather({ weather }: { weather: Weather }) {
  const { locale } = useLocale()
  const t = publicCopy[locale]
  if (weather?.status !== 'fresh' && weather?.status !== 'stale') return <p className="ws-section-note">{t.weatherUnavailable}</p>
  const { location, summary, points } = weather.data
  const value = (reading: number | null) => <PublicValue value={formatDecimal(locale, reading)} />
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
                <td>{value(point.temperature_c)}</td><td>{value(point.relative_humidity_pct)}</td>
                <td>{value(point.precipitation_mm_hour)}</td><td>{value(point.soil_temperature_c)}</td>
              </tr>
            ))}
          </tbody>
        </PublicTableScroll>
    </div>
  )
}
