import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { FeatureCollection, MultiPolygon } from 'geojson'
import { geoJSON, latLngBounds, map as createLeafletMap, tileLayer, type GeoJSON as GeoJSONLayer, type Map as LeafletMap, type PathOptions } from 'leaflet'
import { ChevronDown, Layers, LocateFixed, Maximize2, Minus, Plus } from 'lucide-react'
import { chartVar, countLevel, countLevels } from './chartColors'
import { DashboardCard } from './DashboardCard'
import { isSmallGroup, riskLevel, riskLevels } from './riskSummary'
import { useNavigate } from 'react-router'
import { appCopy, useLocale } from '../../shared/i18n/locale'
import shapes from './assets/thailand-provinces.json'
import { dashboardCopy } from './copy'
import { weatherQueryOptions, type DashboardScope, type DashboardSections } from './dashboardApi'
import { dashboardProvinceQuery } from './dashboardCriteria'
import 'leaflet/dist/leaflet.css'

type Province = DashboardSections['regional']['provinces'][number]
type Metric = 'temperature_c' | 'relative_humidity_pct' | 'precipitation_mm_hour' | 'soil_temperature_c'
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
  const map = useRef<LeafletMap | null>(null)
  const cleanupMap = useRef<(() => void) | null>(null)
  const geoLayer = useRef<GeoJSONLayer<ProvinceMetadata, MultiPolygon> | null>(null)
  const data = useMemo(() => new Map<string | undefined, Province>(rows.map((row) => [provinceKey(row.province), row])), [rows])
  const [fullscreen, setFullscreen] = useState(false)
  const [fullscreenError, setFullscreenError] = useState(false)
  const maxCount = rows.reduce((max, row) => Math.max(max, row.positive_count), 0)

  const mountMap = useCallback((el: HTMLDivElement | null) => {
    if (!el) {
      cleanupMap.current?.()
      cleanupMap.current = null
      return
    }
    const instance = createLeafletMap(el, {
      zoomSnap: 0.25,
      minZoom: 3,
      maxZoom: 10,
      zoomControl: false,
      scrollWheelZoom: false,
      zoomAnimation: false,
    })
    tileLayer(osmTiles, {
      attribution: osmAttribution,
      referrerPolicy: 'strict-origin-when-cross-origin',
      noWrap: true,
    }).addTo(instance)
    instance.fitBounds(thailandBounds)
    instance.invalidateSize({ pan: false })
    const observer = new ResizeObserver(() => instance.invalidateSize({ pan: false }))
    observer.observe(el)
    map.current = instance
    cleanupMap.current = () => {
      observer.disconnect()
      instance.remove()
      map.current = null
    }
  }, [])

  useEffect(() => {
    function syncFullscreen() { setFullscreen(document.fullscreenElement === shell.current) }
    document.addEventListener('fullscreenchange', syncFullscreen)
    return () => document.removeEventListener('fullscreenchange', syncFullscreen)
  }, [])

  useEffect(() => {
    const number = new Intl.NumberFormat(locale)
    const layer = geoJSON<ProvinceMetadata, MultiPolygon>(geoData, {
      onEachFeature: (feature, path) => {
        const { name, key } = feature.properties
        const row = data.get(key)
        const caption = document.createElement('span')
        caption.textContent = row ? tooltipText(row, number, t.smallGroupHint) : name
        path.bindTooltip(caption, { sticky: true })
        if (row) path.on('click', () => { void navigate(dashboardProvinceQuery(query, row.province)) })
      },
    })
    map.current?.addLayer(layer)
    // Tooltip focus listeners put SVG paths in Chromium's Tab order; keep every rebuilt path out of it.
    map.current?.getContainer().querySelectorAll('.leaflet-overlay-pane path').forEach((path) => path.setAttribute('tabindex', '-1'))
    geoLayer.current = layer
    return () => { layer.remove() }
  }, [data, query, locale, navigate, t.smallGroupHint])

  // Query and language build the layer anew above, and a new layer needs its colours again.
  useEffect(() => {
    const selectedKeys = new Set(province.map(provinceKey))
    geoLayer.current?.setStyle((feature): PathOptions => {
      const key = feature?.properties.key
      const row = data.get(key)
      const selected = key !== undefined && selectedKeys.has(key)
      return {
        color: chartVar(selected ? 'selected' : 'outline'),
        weight: selected ? 2.5 : 0.7,
        fillColor: mapFill(row, byCount, maxCount),
        fillOpacity: row ? (isSmallGroup(row.sample_count) ? 0.4 : 0.72) : 0.24,
        dashArray: row && isSmallGroup(row.sample_count) ? '3 3' : '',
      }
    })
  }, [data, byCount, province, query, maxCount, locale, navigate])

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
            <div ref={mountMap} className="absolute inset-0 h-full w-full" />
            <MapZoomButtons map={map} />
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

function tooltipText(row: Province, number: Intl.NumberFormat, hint: string) {
  const text = `${row.province} · ${number.format(row.positive_pct)}% · ${number.format(row.positive_count)}/${number.format(row.sample_count)}`
  return isSmallGroup(row.sample_count) ? `${text} · ${hint}` : text
}

function mapFill(row: Province | undefined, byCount: boolean, maxCount: number) {
  if (!row) return chartVar('nodata')
  if (byCount) return row.positive_count === 0 ? chartVar('heat-0') : chartVar('count-' + countLevel(row.positive_count, maxCount))
  return chartVar('risk-' + riskLevel(row.positive_pct))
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
