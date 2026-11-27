import { useQuery } from '@tanstack/react-query'
import { appCopy, useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import { getWeather, type DashboardScope, type WeatherResponse } from './dashboardApi'

const metrics = ['temperature_c', 'relative_humidity_pct', 'precipitation_mm_hour', 'soil_temperature_c'] as const
type WeatherData = NonNullable<WeatherResponse['data']>

export function WeatherPanel({ query, scope, token }: { query: string; scope: DashboardScope; token: string }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const result = useQuery({
    queryKey: ['dashboard-weather', scope, query],
    queryFn: ({ signal }) => getWeather(query, token, signal),
  })

  const response = result.data
  return (
    <section className="dash-panel" aria-labelledby="dashboard-weather-title">
      <h2 id="dashboard-weather-title" className="text-lg font-semibold">{t.weather}</h2>
      {result.isPending && <output className="mt-2 block text-muted">{appCopy[locale].loading}</output>}
      {result.isError && <div className="mt-2 flex items-center gap-3">
        <output className="text-muted">{t.weatherUnavailable}</output>
        <button type="button" className="dash-control" onClick={() => { void result.refetch() }}>{t.retry}</button>
      </div>}
      {response?.status === 'unavailable' && <p className="mt-2 text-muted">{t.weatherUnavailable}</p>}
      {response && response.status !== 'unavailable' && <WeatherReadings data={response.data} stale={response.status === 'stale'} />}
    </section>
  )
}

function WeatherReadings({ data, stale }: { data: WeatherData; stale: boolean }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const formatter = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 })
  const format = (value: number | null) => value === null ? '—' : formatter.format(value)
  const first = data.points[0]?.date

  return (
    <>
      <p className="mt-2 text-sm text-muted">
        {data.location.label}
        {first && <> · {first} – {data.points.at(-1)?.date}</>}
        {stale && <> · {t.weatherStale}</>}
      </p>
      <dl className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {metrics.map((metric) => <div key={metric} className="rounded-md border border-brand/10 p-3">
          <dt className="text-xs text-muted">{t[metric]}</dt>
          <dd className="mt-1 font-semibold tabular-nums">{format(data.summary[metric])}</dd>
        </div>)}
      </dl>
      <details className="mt-3">
        <summary className="cursor-pointer font-semibold">{t.readings}</summary>
        <WeatherRows data={data} format={format} />
      </details>
    </>
  )
}

function WeatherRows({ data, format }: { data: WeatherData; format: (value: number | null) => string }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  if (data.points.length === 0) return <p className="mt-2 text-muted">{t.unavailableSection}</p>
  return (
    <div className="mt-2 max-h-72 overflow-auto">
      <table className="dash-table">
        <thead><tr>
          <th scope="col">{t.day}</th>
          {metrics.map((metric) => <th key={metric} scope="col">{t[metric]}</th>)}
        </tr></thead>
        <tbody>
          {data.points.map((point) => <tr key={point.date}>
            <th scope="row">{point.date}</th>
            {metrics.map((metric) => <td key={metric} className="tabular-nums">{format(point[metric])}</td>)}
          </tr>)}
        </tbody>
      </table>
    </div>
  )
}
