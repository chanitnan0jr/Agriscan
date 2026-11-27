import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { FeatureCollection, MultiPolygon } from 'geojson'
import { geoJSON, type GeoJSON as GeoJSONLayer, type Map as LeafletMap, type PathOptions } from 'leaflet'
import { MapContainer, TileLayer, useMap } from 'react-leaflet'
import { Maximize2, Minus, Plus } from 'lucide-react'
import { useNavigate } from 'react-router'
import { appCopy, useLocale } from '../../shared/i18n/locale'
import shapes from './assets/thailand-provinces.json'
import { dashboardCopy } from './copy'
import { getWeather, type DashboardScope, type DashboardSections } from './dashboardApi'
import { dashboardProvinceQuery } from './dashboardCriteria'
import 'leaflet/dist/leaflet.css'

type Province = DashboardSections['regional']['provinces'][number]
type Metric = 'temperature_c' | 'relative_humidity_pct' | 'precipitation_mm_hour' | 'soil_temperature_c'
type Mode = 'rate' | 'count' | Metric
type ProvinceMetadata = { name: string; key: string }

const metrics = ['temperature_c', 'relative_humidity_pct', 'precipitation_mm_hour', 'soil_temperature_c'] as const
const sampleColors = ['#60a5fa', '#3b82f6', '#2563eb', '#1d4ed8', '#172554'] as const
const rateColors = ['#10b981', '#ffc72c', '#ea580c', '#7a1f1f'] as const
const provinceAliases = new Map(Object.entries({
  bangkokmetropolis: 'bangkok', กรุงเทพมหานคร: 'bangkok', 'กรุงเทพฯ': 'bangkok',
  phranakhonsiayutthaya: 'ayutthaya', พระนครศรีอยุธยา: 'ayutthaya', เชียงใหม่: 'chiangmai',
}))
const osmTiles = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const osmAttribution = '&copy; <a href="https://www.openstreetmap.org/copyright" rel="noreferrer">OpenStreetMap contributors</a>'
const mapControl = 'rounded-xl border border-gfs-maroon/20 bg-white/90 p-2 text-gfs-maroon hover:bg-gfs-maroon hover:text-white dark:bg-slate-900/90 dark:text-gfs-gold'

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
    <section ref={shell} data-map-shell="" className="relative isolate flex min-w-0 flex-col overflow-hidden rounded-gfs-card border border-gfs-maroon/15 bg-white shadow-gfs-card dark:border-white/10 dark:bg-slate-900/80"
      aria-labelledby="dashboard-map-title">
      <header className="flex items-center justify-between gap-3 border-b border-gfs-maroon/10 px-6 pt-5 pb-3 dark:border-white/10 dark:bg-slate-900">
        <div className="flex items-center gap-3">
          <span className="h-6 w-1.5 shrink-0 rounded-full bg-gfs-gold" />
          <div>
            <h2 id="dashboard-map-title" className="text-xl font-bold tracking-tight text-gfs-maroon dark:text-white">{t.atlas}</h2>
            <p className="text-xs font-medium text-gfs-text-muted">{t.mapDescription}</p>
          </div>
        </div>
        <button type="button" className={mapControl} aria-label={fullscreen ? t.close : t.fullScreen} onClick={() => { void toggleFullscreen() }}>
          <Maximize2 className="size-4" />
        </button>
      </header>
      {fullscreenError && <p role="alert" className="px-6 text-sm text-danger">{t.fullscreenUnavailable}</p>}
      <div className="flex min-h-0 flex-1 flex-col px-4 pt-4 pb-6 sm:px-6">
        <section className="relative isolate min-h-[420px] flex-1 overflow-hidden rounded-gfs-card border border-gfs-maroon/15 shadow-inner" aria-label={t.map}>
          <MapContainer ref={map} center={[13.7, 100.5]} zoom={6} minZoom={3} maxZoom={10}
            className="absolute inset-0 h-full w-full" zoomControl={false} scrollWheelZoom={false} zoomAnimation={false}>
            <TileLayer url={osmTiles} attribution={osmAttribution} referrerPolicy="strict-origin-when-cross-origin" noWrap />
            <ProvinceLayer rows={rows} mode={mode} province={province} query={query} maxCount={maxCount} />
            <MapResize />
          </MapContainer>
          <MapZoomButtons map={map} />
          <div className="absolute end-4 top-4 z-[1000] grid justify-items-end gap-2">
            <select aria-label={t.mapMode} value={mode} className="h-10 max-w-full rounded-full border border-gfs-maroon/20 bg-white/90 px-3 text-xs font-bold text-gfs-maroon shadow-sm dark:bg-slate-900/90 dark:text-gfs-gold" onChange={(event) => changeMode(event.currentTarget.value)}>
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
        color: selected ? '#7a1f1f' : '#64748b',
        weight: selected ? 2.5 : 0.7,
        fillColor: mapFill(row, mode, selected, maxCount),
        fillOpacity: row ? 0.72 : 0.24,
      }
    })
  }, [data, mode, province, query, maxCount, locale, navigate, map])

  return null
}

function mapFill(row: Province | undefined, mode: Mode, selected: boolean, maxCount: number) {
  if (selected && mode !== 'count' && mode !== 'rate') return '#0891b2'
  if (!row) return '#e2e8f0'
  if (mode === 'count') {
    if (row.positive_count === 0) return '#f0e8dc'
    const fraction = row.positive_count / maxCount
    return sampleColors.reduce<string>((color, band, index) => fraction > index / sampleColors.length ? band : color, sampleColors[0])
  }
  if (row.positive_pct >= 75) return rateColors[3]
  if (row.positive_pct >= 50) return rateColors[2]
  if (row.positive_pct >= 25) return rateColors[1]
  return rateColors[0]
}

function MapResize() {
  const map = useMap()
  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize({ pan: false }))
    observer.observe(map.getContainer())
    return () => observer.disconnect()
  }, [map])
  return null
}

function MapZoomButtons({ map }: { map: RefObject<LeafletMap | null> }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  return <div className="absolute bottom-6 left-6 z-[1000] flex gap-1">
    <button type="button" className={mapControl} aria-label={t.zoomOut} onClick={() => map.current?.zoomOut()}><Minus className="size-4" /></button>
    <button type="button" className={mapControl} aria-label={t.zoomIn} onClick={() => map.current?.zoomIn()}><Plus className="size-4" /></button>
  </div>
}

function MapWeather({ metric, query, token, scope }: { metric: Metric; query: string; token: string; scope: DashboardScope }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const result = useQuery({
    queryKey: ['dashboard-weather', scope, query],
    queryFn: ({ signal }) => getWeather(query, token, signal),
  })
  const data = result.data?.data
  const value = data?.summary[metric]
  return <div className="rounded-gfs-card border border-gfs-maroon/20 bg-white/90 p-3 text-xs font-bold shadow-gfs-card dark:bg-slate-900/90">
    <p className="text-gfs-text-muted">NASA POWER {data?.location.label}</p>
    <p className="mt-1 text-lg text-gfs-maroon dark:text-gfs-gold">{value == null ? '—' : new Intl.NumberFormat(locale).format(value)}</p>
    <p>{result.isPending ? appCopy[locale].loading : t[metric]}</p>
  </div>
}

function Legend({ byCount, maxCount }: { byCount: boolean; maxCount: number }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  return <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-gfs-maroon/10 pt-4 text-[10px] font-bold text-gfs-text-muted">
    <span className="uppercase">{byCount ? t.positive_samples : t.rate}</span>
    {byCount ? (
      <div className="flex items-center gap-1">
        <span>0</span>
        {sampleColors.map((color) => <span key={color} className="h-2.5 w-4 rounded-sm" style={{ backgroundColor: color }} />)}
        <span>{new Intl.NumberFormat(locale).format(maxCount)}</span>
      </div>
    ) : rateColors.map((color, index) => <span key={color} className="flex items-center gap-1.5">
      <span className="size-2.5 rounded-full" style={{ backgroundColor: color }} />
      {index * 25}–{(index + 1) * 25}%
    </span>)}
  </div>
}
