import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { FeatureCollection, MultiPolygon } from 'geojson'
import { geoJSON, latLngBounds, type GeoJSON as GeoJSONLayer, type Map as LeafletMap, type PathOptions } from 'leaflet'
import { MapContainer, TileLayer, useMap } from 'react-leaflet'
import { LocateFixed, Maximize2, Minus, Plus } from 'lucide-react'
import { chartVar, countLevel, countLevels, rateLevel, rateLevels } from './chartColors'
import { useNavigate } from 'react-router'
import { appCopy, useLocale } from '../../shared/i18n/locale'
import shapes from './assets/thailand-provinces.json'
import { dashboardCopy } from './copy'
import { weatherQueryOptions, type DashboardScope, type DashboardSections } from './dashboardApi'
import { dashboardProvinceQuery } from './dashboardCriteria'
import 'leaflet/dist/leaflet.css'

type Province = DashboardSections['regional']['provinces'][number]
type Metric = 'temperature_c' | 'relative_humidity_pct' | 'precipitation_mm_hour' | 'soil_temperature_c'
type Mode = 'rate' | 'count' | Metric
type ProvinceMetadata = { name: string; key: string }

const metrics = ['temperature_c', 'relative_humidity_pct', 'precipitation_mm_hour', 'soil_temperature_c'] as const
const provinceAliases = new Map(Object.entries({
  bangkokmetropolis: 'bangkok', กรุงเทพมหานคร: 'bangkok', 'กรุงเทพฯ': 'bangkok',
  phranakhonsiayutthaya: 'ayutthaya', พระนครศรีอยุธยา: 'ayutthaya', เชียงใหม่: 'chiangmai',
}))
const thailandBounds = latLngBounds([5.6, 97.3], [20.5, 105.7])
const osmTiles = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const osmAttribution = '&copy; <a href="https://www.openstreetmap.org/copyright" rel="noreferrer">OpenStreetMap contributors</a>'

function provinceKey(name: string) {
  const normalized = name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '')
  return provinceAliases.get(normalized) ?? normalized
}

const geoData: FeatureCollection<MultiPolygon, ProvinceMetadata> = {
  type: 'FeatureCollection',
  features: shapes.map(({ name, coordinates }) => ({
    type: 'Feature', properties: { name, key: provinceKey(name) },
    geometry: { type: 'MultiPolygon', coordinates },
  })),
}

type MapProps = {
  rows: readonly Province[]
  province: string
  query: string
  scope: DashboardScope
  token: string
  byCount: boolean
  onModeChange: (byCount: boolean) => void
}

export default function RegionalRiskMap({ rows, province, query, scope, token, byCount, onModeChange }: MapProps) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const [weatherMode, setWeatherMode] = useState<Metric>()
  const mode = weatherMode ?? (byCount ? 'count' : 'rate')
  const shell = useRef<HTMLElement>(null)
  const map = useRef<LeafletMap>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const [fullscreenError, setFullscreenError] = useState(false)
  useEffect(() => {
    function syncFullscreen() { setFullscreen(document.fullscreenElement === shell.current) }
    document.addEventListener('fullscreenchange', syncFullscreen)
    return () => document.removeEventListener('fullscreenchange', syncFullscreen)
  }, [])
  const maxCount = rows.reduce((max, row) => Math.max(max, row.positive_count), 0)

  function changeMode(value: string) {
    setWeatherMode(metrics.find((item) => item === value))
    onModeChange(value === 'count')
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

  return (
    <section ref={shell} data-map-shell="" className="ws-surface relative isolate" aria-labelledby="dashboard-map-title">
      <header className="ws-surface-body dash-section-head">
        <div>
          <h2 id="dashboard-map-title" className="ws-section-title">{t.atlas}</h2>
          <p className="ws-section-note">{t.mapDescription}</p>
        </div>
        <button type="button" className="ws-control dash-collapse" aria-label={fullscreen ? t.close : t.fullScreen} onClick={() => { void toggleFullscreen() }}>
          <Maximize2 aria-hidden="true" className="size-4" />
        </button>
      </header>
      {fullscreenError && <p role="alert" className="ws-surface-body text-danger">{t.fullscreenUnavailable}</p>}
      <div className="ws-surface-body flex min-h-0 flex-1 flex-col gap-4">
        <section className="dash-map" aria-label={t.map}>
          <MapContainer ref={map} bounds={thailandBounds} zoomSnap={0.25} minZoom={3} maxZoom={10}
            className="absolute inset-0 h-full w-full" zoomControl={false} scrollWheelZoom={false} zoomAnimation={false}>
            <TileLayer url={osmTiles} attribution={osmAttribution} referrerPolicy="strict-origin-when-cross-origin" noWrap />
            <ProvinceLayer rows={rows} mode={mode} province={province} query={query} maxCount={maxCount} />
            <MapResize />
          </MapContainer>
          <MapZoomButtons map={map} />
          <div className="dash-map-select">
            <select aria-label={t.mapMode} value={mode} className="ws-control" onChange={(event) => changeMode(event.currentTarget.value)}>
              <option value="rate">{t.rate}</option>
              <option value="count">{t.positive_samples}</option>
              {metrics.map((metric) => <option key={metric} value={metric}>{t[metric]}</option>)}
            </select>
            {weatherMode && <MapWeather metric={weatherMode} query={query} token={token} scope={scope} />}
          </div>
        </section>
        <Legend byCount={byCount} maxCount={maxCount} />
      </div>
    </section>
  )
}

function ProvinceLayer({ rows, mode, province, query, maxCount }: {
  rows: readonly Province[]
  mode: Mode
  province: string
  query: string
  maxCount: number
}) {
  const { locale } = useLocale()
  const navigate = useNavigate()
  const map = useMap()
  const ref = useRef<GeoJSONLayer<ProvinceMetadata, MultiPolygon>>(null)
  const data = useMemo(() => new Map<string | undefined, Province>(rows.map((row) => [provinceKey(row.province), row])), [rows])

  useEffect(() => {
    const number = new Intl.NumberFormat(locale)
    const layer = geoJSON<ProvinceMetadata, MultiPolygon>(geoData, {
      onEachFeature: (feature, path) => {
        const { name, key } = feature.properties
        const row = data.get(key)
        const caption = document.createElement('span')
        caption.textContent = row ? row.province + ' · ' + number.format(row.positive_pct) + '%' : name
        path.bindTooltip(caption, { sticky: true })
        if (row) path.on('click', () => { void navigate(dashboardProvinceQuery(query, row.province)) })
      },
    }).addTo(map)
    ref.current = layer
    return () => { layer.remove() }
  }, [data, query, locale, navigate, map])

  useEffect(() => {
    const selectedKey = provinceKey(province)
    ref.current?.setStyle((feature): PathOptions => {
      const key = feature?.properties.key
      const row = data.get(key)
      const selected = key === selectedKey
      return {
        color: chartVar(selected ? 'selected' : 'outline'),
        weight: selected ? 2.5 : 0.7,
        fillColor: mapFill(row, mode, selected, maxCount),
        fillOpacity: row ? 0.72 : 0.24,
      }
    })
  }, [data, mode, province, query, maxCount, locale, navigate, map])

  return null
}

function mapFill(row: Province | undefined, mode: Mode, selected: boolean, maxCount: number) {
  if (selected && mode !== 'count' && mode !== 'rate') return chartVar('humidity')
  if (!row) return chartVar('nodata')
  if (mode === 'count') return row.positive_count === 0 ? chartVar('heat-0') : chartVar('count-' + countLevel(row.positive_count, maxCount))
  return chartVar('rate-' + rateLevel(row.positive_pct))
}

function MapResize() {
  const map = useMap()
  useEffect(() => {
    map.invalidateSize({ pan: false })
    map.fitBounds(thailandBounds)
    const observer = new ResizeObserver(() => map.invalidateSize({ pan: false }))
    observer.observe(map.getContainer())
    return () => observer.disconnect()
  }, [map])
  return null
}

function MapZoomButtons({ map }: { map: RefObject<LeafletMap | null> }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  return <div className="dash-map-zoom">
    <button type="button" className="ws-control" aria-label={t.resetView} onClick={() => map.current?.fitBounds(thailandBounds)}><LocateFixed aria-hidden="true" className="size-4" /></button>
    <button type="button" className="ws-control" aria-label={t.zoomOut} onClick={() => map.current?.zoomOut()}><Minus aria-hidden="true" className="size-4" /></button>
    <button type="button" className="ws-control" aria-label={t.zoomIn} onClick={() => map.current?.zoomIn()}><Plus aria-hidden="true" className="size-4" /></button>
  </div>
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
  return <div className="dash-legend">
    <span className="font-semibold text-body">{byCount ? t.positive_samples : t.rate}</span>
    {byCount ? (
      <span>
        0{countLevels.map((level) => <i key={level} className="dash-swatch" data-count={level} />)}
        {new Intl.NumberFormat(locale).format(maxCount)}
      </span>
    ) : rateLevels.map((level) => <span key={level}>
      <i className="dash-swatch" data-rate={level} />{(level - 1) * 25}–{level * 25}%
    </span>)}
  </div>
}
