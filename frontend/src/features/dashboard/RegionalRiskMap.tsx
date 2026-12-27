import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, Layers, Maximize2 } from 'lucide-react'
import { countLevels } from './chartColors'
import { DashboardCard } from './DashboardCard'
import ProvinceMap from './ProvinceMap'
import { riskLevels } from './riskSummary'
import { useNavigate } from 'react-router'
import { appCopy, useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import { weatherQueryOptions, type DashboardScope, type DashboardSections } from './dashboardApi'
import { dashboardProvinceQuery } from './dashboardCriteria'

type Province = DashboardSections['regional']['provinces'][number]
type Metric = 'temperature_c' | 'relative_humidity_pct' | 'precipitation_mm_hour' | 'soil_temperature_c'

const metrics = ['temperature_c', 'relative_humidity_pct', 'precipitation_mm_hour', 'soil_temperature_c'] as const

type MapProps = {
  rows: readonly Province[]
  province: readonly string[]
  query: string
  scope: DashboardScope
  token: string
  byCount: boolean
  onModeChange: (byCount: boolean) => void
}

export default function RegionalRiskMap({ rows, province, query, scope, token, byCount, onModeChange }: MapProps) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const navigate = useNavigate()
  const [weatherMode, setWeatherMode] = useState<Metric>()
  const shell = useRef<HTMLDivElement>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const [fullscreenError, setFullscreenError] = useState(false)
  const maxCount = rows.reduce((max, row) => Math.max(max, row.positive_count), 0)

  const selectProvince = useCallback((name: string) => {
    void navigate(dashboardProvinceQuery(query, name))
  }, [navigate, query])

  useEffect(() => {
    function syncFullscreen() { setFullscreen(document.fullscreenElement === shell.current) }
    document.addEventListener('fullscreenchange', syncFullscreen)
    return () => document.removeEventListener('fullscreenchange', syncFullscreen)
  }, [])

  function changeMode(value: string) {
    const metric = metrics.find((item) => item === value)
    setWeatherMode(metric)
    // Weather shows a value beside the map. The colours, the legend and the ranking stay on the rate or the count.
    if (!metric) onModeChange(value === 'count')
  }

  async function toggleFullscreen() {
    setFullscreenError(false)
    try {
      if (fullscreen) await document.exitFullscreen()
      else await shell.current?.requestFullscreen()
    } catch {
      setFullscreenError(true)
    }
  }

  const subtitle = <>
    {t.atlasMeta} <span aria-hidden="true" className="db-sub-sep">•</span>{' '}
    <b className="db-sub-strong">{byCount ? t.atlasCount : t.atlasRate}</b>
  </>
  const fullscreenButton = (
    <button type="button" className="ws-control db-icon-btn" aria-label={fullscreen ? t.close : t.fullScreen} onClick={() => { void toggleFullscreen() }}>
      <Maximize2 aria-hidden="true" className="size-4" />
    </button>
  )

  return (
    <div ref={shell} data-map-shell="" className="dash-atlas">
      <DashboardCard title={t.atlas} subtitle={subtitle} actions={fullscreenButton}>
        {fullscreenError && <p role="alert" className="mb-4 text-danger">{t.fullscreenUnavailable}</p>}
        <div className="dash-atlas-body">
          <section className="dash-map" aria-label={t.map}>
            <ProvinceMap rows={rows} selected={province} countMax={byCount ? maxCount : undefined} onSelect={selectProvince} />
            <div className="dash-map-select">
              <div className="db-map-pill">
                <Layers aria-hidden="true" className="size-4" />
                <select aria-label={t.mapMode} value={weatherMode ?? (byCount ? 'count' : 'rate')} onChange={(event) => changeMode(event.currentTarget.value)}>
                  <option value="rate">{t.rate}</option>
                  <option value="count">{t.positive_samples}</option>
                  {metrics.map((metric) => <option key={metric} value={metric}>{t[metric]}</option>)}
                </select>
                <ChevronDown aria-hidden="true" className="size-4" />
              </div>
              {weatherMode && <MapWeather metric={weatherMode} query={query} token={token} scope={scope} />}
            </div>
          </section>
          <Legend byCount={byCount} maxCount={maxCount} />
        </div>
      </DashboardCard>
    </div>
  )
}

function MapWeather({ metric, query, token, scope }: { metric: Metric; query: string; token: string; scope: DashboardScope }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const result = useQuery(weatherQueryOptions(query, scope, token))
  const data = result.data?.data
  const value = data?.summary[metric]
  return <div className="ws-surface ws-surface-body grid gap-1 py-3">
    <p className="ws-section-note">NASA POWER {data?.location.label}</p>
    <p className="text-lg font-semibold tabular-nums">{value == null ? '—' : new Intl.NumberFormat(locale).format(value)}</p>
    <p className="ws-section-note">{result.isPending ? appCopy[locale].loading : t[metric]}</p>
  </div>
}

function Legend({ byCount, maxCount }: { byCount: boolean; maxCount: number }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  return <div className="db-legend">
    <span className="db-legend-title">{byCount ? t.positive_samples : t.riskSeverity}</span>
    {byCount ? (
      <span>
        0{countLevels.map((level) => <i key={level} className="dash-swatch" data-count={level} />)}
        {new Intl.NumberFormat(locale).format(maxCount)}
      </span>
    ) : riskLevels.map((level) => <span key={level}>
      <i className="db-dot" data-level={level} />{t[`levelName_${level}`]}
    </span>)}
  </div>
}
