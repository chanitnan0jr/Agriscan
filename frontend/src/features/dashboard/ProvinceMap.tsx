import { useCallback, useEffect, useMemo, useRef, type RefObject } from 'react'
import type { FeatureCollection, MultiPolygon } from 'geojson'
import { geoJSON, latLngBounds, map as createLeafletMap, tileLayer, type GeoJSON as GeoJSONLayer, type Map as LeafletMap, type PathOptions } from 'leaflet'
import { LocateFixed, Minus, Plus } from 'lucide-react'
import { useLocale } from '../../shared/i18n/locale'
import { chartVar, countLevel } from './chartColors'
import { dashboardCopy } from './copy'
import { isSmallGroup, riskLevel } from './riskSummary'
import shapes from './assets/thailand-provinces.json'
import 'leaflet/dist/leaflet.css'

export type MapProvince = {
  province: string
  sample_count: number
  positive_count: number
  positive_pct: number
}

type ProvinceMetadata = { name: string; key: string }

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

const provinceKeys = new Set(geoData.features.map((feature) => feature.properties.key))
const noSelection: readonly string[] = []

type Props = {
  rows: readonly MapProvince[]
  selected?: readonly string[]
  countMax?: number | undefined
  onSelect?: (province: string) => void
  noDataLabel?: string
  scrollOnTouch?: boolean
}

export default function ProvinceMap({ rows, selected = noSelection, countMax, onSelect, noDataLabel, scrollOnTouch = false }: Props) {
  const { locale } = useLocale()
  const smallGroupHint = dashboardCopy[locale].smallGroupHint
  const map = useRef<LeafletMap | null>(null)
  const cleanupMap = useRef<(() => void) | null>(null)
  const geoLayer = useRef<GeoJSONLayer<ProvinceMetadata, MultiPolygon> | null>(null)
  const fittedChoice = useRef('')
  const data = useMemo(() => new Map<string | undefined, MapProvince>(rows.map((row) => [provinceKey(row.province), row])), [rows])
  const selectedKeys = useMemo(() => new Set(selected.map(provinceKey)), [selected])
  const knownChoice = [...selectedKeys].filter((key) => provinceKeys.has(key)).sort().join(',')
  const choice = selected.length > 0 && !knownChoice ? null : knownChoice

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
      dragging: !scrollOnTouch,
    })
    // Keep Leaflet's pinch handler active while reserving single-finger drags for page scrolling.
    const syncDragging = (event: PointerEvent) => {
      if (event.pointerType === 'mouse') instance.dragging.enable()
      else instance.dragging.disable()
    }
    if (scrollOnTouch) el.addEventListener('pointerdown', syncDragging, true)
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
    fittedChoice.current = ''
    cleanupMap.current = () => {
      el.removeEventListener('pointerdown', syncDragging, true)
      observer.disconnect()
      instance.remove()
      map.current = null
    }
  }, [scrollOnTouch])

  useEffect(() => {
    const number = new Intl.NumberFormat(locale)
    const layer = geoJSON<ProvinceMetadata, MultiPolygon>(geoData, {
      onEachFeature: (feature, path) => {
        const { name, key } = feature.properties
        const row = data.get(key)
        path.bindTooltip(provinceTooltip(row, name, number, smallGroupHint, noDataLabel), { sticky: true })
        if (row && onSelect) path.on('click', () => onSelect(row.province))
      },
    })
    map.current?.addLayer(layer)
    // Tooltip focus listeners put SVG paths in Chromium's Tab order; keep every rebuilt path out of it.
    map.current?.getContainer().querySelectorAll('.leaflet-overlay-pane path').forEach((path) => path.setAttribute('tabindex', '-1'))
    geoLayer.current = layer
    return () => { layer.remove() }
  }, [data, locale, onSelect, smallGroupHint, noDataLabel, scrollOnTouch])

  // Every rebuilt layer needs its colours, even if only the tooltip language or click handler changed.
  useEffect(() => {
    geoLayer.current?.setStyle((feature): PathOptions => {
      const key = feature?.properties.key
      const row = data.get(key)
      const highlighted = key !== undefined && selectedKeys.has(key)
      return {
        color: chartVar(highlighted ? 'selected' : 'outline'),
        weight: highlighted ? 2.5 : 0.7,
        fillColor: mapFill(row, countMax),
        fillOpacity: row ? (isSmallGroup(row.sample_count) ? 0.4 : 0.72) : 0.24,
        dashArray: dashArray(row, noDataLabel),
      }
    })
  }, [data, selectedKeys, countMax, locale, onSelect, smallGroupHint, noDataLabel, scrollOnTouch])

  useEffect(() => {
    if (choice === null || choice === fittedChoice.current) return
    fittedChoice.current = choice
    geoLayer.current?.invoke('closeTooltip')
    if (!choice) {
      map.current?.fitBounds(thailandBounds, { animate: false })
      return
    }
    const keys = new Set(choice.split(','))
    const bounds = geoJSON<ProvinceMetadata, MultiPolygon>(geoData, {
      filter: (feature) => keys.has(feature.properties.key),
    }).getBounds()
    // Leave room for the layer picker above and the zoom buttons below.
    map.current?.fitBounds(bounds, { paddingTopLeft: [24, 64], paddingBottomRight: [24, 72], maxZoom: 8, animate: false })
  }, [choice, scrollOnTouch])

  const resetView = () => {
    geoLayer.current?.invoke('closeTooltip')
    map.current?.fitBounds(thailandBounds, { animate: false })
  }

  return <>
    <div ref={mountMap} className="absolute inset-0 h-full w-full" />
    <MapZoomButtons map={map} onReset={resetView} />
  </>
}

function dashArray(row: MapProvince | undefined, noDataLabel: string | undefined) {
  if (!row) return noDataLabel === undefined ? '' : '1 2'
  return isSmallGroup(row.sample_count) ? '3 3' : ''
}

function provinceTooltip(row: MapProvince | undefined, name: string, number: Intl.NumberFormat, hint: string, noDataLabel: string | undefined) {
  const caption = document.createElement('span')
  if (!row) {
    caption.textContent = noDataLabel === undefined ? name : `${name} · ${noDataLabel}`
    return caption
  }
  caption.append(`${row.province} · ${number.format(row.positive_pct)}% · ${number.format(row.positive_count)}/`,
    document.createElement('wbr'), number.format(row.sample_count))
  if (isSmallGroup(row.sample_count)) caption.append(` · ${hint}`)
  return caption
}

function mapFill(row: MapProvince | undefined, countMax: number | undefined) {
  if (!row) return chartVar('nodata')
  if (countMax !== undefined) return row.positive_count === 0 ? chartVar('heat-0') : chartVar('count-' + countLevel(row.positive_count, countMax))
  return chartVar('risk-' + riskLevel(row.positive_pct))
}

function MapZoomButtons({ map, onReset }: { map: RefObject<LeafletMap | null>; onReset: () => void }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  return <div className="dash-map-zoom">
    <button type="button" className="ws-control" aria-label={t.resetView} onClick={onReset}><LocateFixed aria-hidden="true" className="size-4" /></button>
    <button type="button" className="ws-control" aria-label={t.zoomOut} onClick={() => map.current?.zoomOut()}><Minus aria-hidden="true" className="size-4" /></button>
    <button type="button" className="ws-control" aria-label={t.zoomIn} onClick={() => map.current?.zoomIn()}><Plus aria-hidden="true" className="size-4" /></button>
  </div>
}
