import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Browser, Map as LeafletMap } from 'leaflet'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import RegionalRiskMap from './RegionalRiskMap'

const example = { region: 'Central', sample_count: 10, dominant_toxin: 'AFB1', dominant_commodity: 'Rice' }
const rows = [
  { ...example, province: 'Bangkok Metropolis', positive_count: 5, positive_pct: 50 },
  { ...example, province: 'Chiang Mai', positive_count: 10, positive_pct: 100 },
  { ...example, province: 'Ayutthaya', positive_count: 0, positive_pct: 0 },
  { ...example, province: 'Chiang Rai', positive_count: 3, positive_pct: 30 },
  { ...example, province: 'Khon Kaen', positive_count: 2, positive_pct: 20 },
]
const makeRow = (province: string, positive_count: number, positive_pct: number) =>
  ({ ...example, province, positive_count, positive_pct })

function RouteState() {
  return <p data-testid="search">{useLocation().search}</p>
}

type Options = { byCount?: boolean; province?: string; query?: string; data?: typeof rows }

function jsx({ byCount = false, province = 'Ayutthaya', query = 'region=Central', data = rows }: Options, onModeChange: () => void) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <LocaleProvider><QueryClientProvider client={client}><MemoryRouter>
    <RegionalRiskMap rows={data} byCount={byCount} onModeChange={onModeChange} province={province} query={query}
      token="lab-token" scope="own_samples" />
    <RouteState />
  </MemoryRouter></QueryClientProvider></LocaleProvider>
}

function open(options: Options = {}) {
  const css = Browser.svg
  Reflect.set(Browser, 'svg', true)
  const onModeChange = vi.fn()
  const view = render(jsx(options, onModeChange))
  return {
    ...view,
    onModeChange,
    rerenderMap(next: Options) { view.rerender(jsx(next, onModeChange)) },
    close() { view.unmount(); Reflect.set(Browser, 'svg', css) },
  }
}

afterEach(() => vi.restoreAllMocks())

it('renders local province geometry, styled from current detection rates, and navigates by province', () => {
  const view = open()
  const overlay = view.container.querySelector('.leaflet-overlay-pane')
  expect(overlay?.querySelectorAll('path')).toHaveLength(77)
  const selected = overlay?.querySelector('path[stroke-width="2.5"]')
  expect(selected).toHaveAttribute('fill', 'var(--dashboard-chart-rate-1)')
  expect(selected).toHaveAttribute('stroke', 'var(--dashboard-chart-selected)')
  expect(overlay?.querySelector('path[stroke="var(--dashboard-chart-outline)"]')).toBeInTheDocument()
  expect(overlay?.querySelectorAll('path[fill="var(--dashboard-chart-rate-3)"]')).toHaveLength(1)
  expect(overlay?.querySelectorAll('path[fill="var(--dashboard-chart-rate-2)"]')).toHaveLength(1)
  expect(overlay?.querySelectorAll('path[fill="var(--dashboard-chart-nodata)"]')).toHaveLength(72)
  const chiangMai = overlay?.querySelector('path[fill="var(--dashboard-chart-rate-4)"]')
  if (!chiangMai) throw new Error('expected Chiang Mai boundary')
  fireEvent.mouseOver(chiangMai)
  expect(view.container.querySelector('.leaflet-tooltip')).toHaveTextContent('Chiang Mai · 100%')
  fireEvent.click(chiangMai)
  expect(screen.getByTestId('search')).toHaveTextContent('?province=Chiang+Mai')
  expect(screen.getByRole('link', { name: 'OpenStreetMap contributors' })).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright')

  // Rate legend lists the four bands and their labels.
  expect(screen.getByText('0–25%')).toBeVisible()
  expect(screen.getByText('25–50%')).toBeVisible()
  expect(screen.getByText('50–75%')).toBeVisible()
  expect(screen.getByText('75–100%')).toBeVisible()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  view.close()
})

it('uses count intensity and switches to an environmental layer for the active province', async () => {
  const data = { location: { label: 'Ayutthaya' }, summary: { temperature_c: 29.36, relative_humidity_pct: null,
    precipitation_mm_hour: 0, precipitation_total_mm: 0, soil_temperature_c: 27.5 }, points: [] }
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ status: 'fresh', data }))
  const view = open({ byCount: true, province: 'Ayutthaya', query: 'province=Ayutthaya' })
  expect(view.container.querySelector('path[stroke-width="2.5"]')).toHaveAttribute('fill', 'var(--dashboard-chart-heat-0)')
  expect(view.container.querySelector('path[fill="var(--dashboard-chart-count-5)"]')).toBeInTheDocument()
  expect(view.container.querySelector('path[fill="var(--dashboard-chart-count-3)"]')).toBeInTheDocument()
  expect(view.container.querySelector('path[fill="var(--dashboard-chart-count-2)"]')).toBeInTheDocument()
  // The count legend lists all five intensity swatches.
  expect(Array.from(view.container.querySelectorAll('.dash-legend i[data-count]')).map((item) => item.getAttribute('data-count'))).toEqual(['1', '2', '3', '4', '5'])
  const selector = screen.getByRole('combobox', { name: 'Map layer' })
  expect(selector).toHaveValue('count')
  await userEvent.selectOptions(selector, 'temperature_c')
  expect(view.onModeChange).toHaveBeenCalledWith(false)
  expect(selector).toHaveValue('temperature_c')
  expect(view.container.querySelector('path[stroke-width="2.5"]')).toHaveAttribute('fill', 'var(--dashboard-chart-humidity)')
  expect(await screen.findByText('29.36')).toBeVisible()
  expect(fetch).toHaveBeenCalledWith('/api/v1/dashboard/weather?province=Ayutthaya', expect.any(Object))
  await userEvent.selectOptions(selector, 'relative_humidity_pct')
  expect(screen.getByText('—')).toBeVisible()
  view.close()
})

it('keeps map fullscreen and zoom controls functional in supported browsers', async () => {
  let resized: (() => void) | undefined
  const observe = vi.fn()
  const disconnect = vi.fn()
  const previousObserver = globalThis.ResizeObserver
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resized = callback }
    observe = observe
    disconnect = disconnect
  })
  const view = open()
  const section = screen.getByRole('region', { name: 'Regional Detection Atlas' })
  let current: HTMLElement | null = null
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => current })
  const setFullscreen = (element: HTMLElement | null) => {
    current = element
    document.dispatchEvent(new Event('fullscreenchange'))
  }
  Object.defineProperty(section, 'requestFullscreen', { configurable: true, value: () => setFullscreen(section) })
  Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: () => setFullscreen(null) })
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Fullscreen map' }))
  expect(screen.getByRole('button', { name: 'Close' })).toBeVisible()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Close' }))
  expect(screen.getByRole('button', { name: 'Fullscreen map' })).toBeVisible()
  Object.defineProperty(section, 'requestFullscreen', { configurable: true, value: () => Promise.reject(new Error('not available')) })
  await user.click(screen.getByRole('button', { name: 'Fullscreen map' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Fullscreen is unavailable.')
  const zoomIn = vi.spyOn(LeafletMap.prototype, 'zoomIn')
  const zoomOut = vi.spyOn(LeafletMap.prototype, 'zoomOut')
  const fit = vi.spyOn(LeafletMap.prototype, 'fitBounds')
  await user.click(screen.getByRole('button', { name: 'Reset map view' }))
  expect(fit).toHaveBeenCalled()
  expect(fit.mock.calls.at(-1)?.[0]).toEqual(expect.objectContaining({ _southWest: expect.objectContaining({ lat: 5.6, lng: 97.3 }) }))
  await user.click(screen.getByRole('button', { name: 'Zoom in' }))
  expect(zoomIn).toHaveBeenCalledOnce()
  await user.click(screen.getByRole('button', { name: 'Zoom out' }))
  expect(zoomOut).toHaveBeenCalledOnce()
  expect(observe).toHaveBeenCalledOnce()
  resized?.()
  expect(view.container.querySelector('.leaflet-map-pane')).toBeInTheDocument()
  Reflect.deleteProperty(document, 'fullscreenElement')
  Reflect.deleteProperty(document, 'exitFullscreen')
  view.close()
  expect(disconnect).toHaveBeenCalledOnce()
  vi.stubGlobal('ResizeObserver', previousObserver)
})

it('registers one fullscreen listener and removes it on unmount', () => {
  const add = vi.spyOn(document, 'addEventListener')
  const remove = vi.spyOn(document, 'removeEventListener')
  const view = open()
  expect(add).toHaveBeenCalledWith('fullscreenchange', expect.any(Function))
  expect(add).toHaveBeenCalledTimes(1)
  view.close()
  expect(remove).toHaveBeenCalledWith('fullscreenchange', expect.any(Function))
})

it('sizes the map on mount, listens to resizes, and hardens the leaflet options', () => {
  const fit = vi.spyOn(LeafletMap.prototype, 'fitBounds')
  const invalidate = vi.spyOn(LeafletMap.prototype, 'invalidateSize')
  let resized: (() => void) | undefined
  const previousObserver = globalThis.ResizeObserver
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resized = callback }
    observe() {}
    disconnect() {}
  })
  const view = open()
  const map = fit.mock.instances[0] as unknown as LeafletMap & { options: { scrollWheelZoom: boolean; zoomAnimation: boolean; zoomControl: boolean } }
  expect(map.options.scrollWheelZoom).toBe(false)
  expect(map.options.zoomAnimation).toBe(false)
  expect(map.options.zoomControl).toBe(false)
  // Fit is called once for the MapContainer bounds and once by MapResize on mount.
  expect(fit).toHaveBeenCalledTimes(2)
  expect(fit.mock.calls[0]?.[0]).toEqual(expect.objectContaining({
    _southWest: expect.objectContaining({ lat: 5.6, lng: 97.3 }),
    _northEast: expect.objectContaining({ lat: 20.5, lng: 105.7 }),
  }))
  expect(invalidate).toHaveBeenCalledWith({ pan: false })
  const layers = (map as unknown as { _layers: Record<string, { _url?: string }> })._layers
  const tile = Object.values(layers).find((layer) => typeof layer._url === 'string')
  expect(tile?._url).toBe('https://tile.openstreetmap.org/{z}/{x}/{y}.png')
  // A resize triggers a second invalidateSize from the observer.
  resized?.()
  expect(invalidate).toHaveBeenCalledTimes(2)
  expect(invalidate).toHaveBeenLastCalledWith({ pan: false })
  view.close()
  vi.stubGlobal('ResizeObserver', previousObserver)
})

it('maps Thai province spellings to the same shape', () => {
  const view = open({ data: [
    makeRow('กรุงเทพมหานคร', 5, 50), makeRow('พระนครศรีอยุธยา', 10, 100), makeRow('เชียงใหม่', 3, 30),
  ] })
  expect(view.container.querySelector('path[fill="var(--dashboard-chart-rate-3)"]')).toBeInTheDocument()
  expect(view.container.querySelector('path[fill="var(--dashboard-chart-rate-4)"]')).toBeInTheDocument()
  expect(view.container.querySelector('path[fill="var(--dashboard-chart-rate-2)"]')).toBeInTheDocument()
  view.close()
})

it('maps the Thai short name and the bare English name of Bangkok', () => {
  const short = open({ data: [makeRow('กรุงเทพฯ', 2, 25)] })
  expect(short.container.querySelector('path[fill="var(--dashboard-chart-rate-2)"]')).toBeInTheDocument()
  short.close()
  const bare = open({ data: [makeRow('Bangkok', 10, 75)] })
  expect(bare.container.querySelector('path[fill="var(--dashboard-chart-rate-4)"]')).toBeInTheDocument()
  bare.close()
})

it('ignores clicks on provinces that have no recorded row', () => {
  const view = open()
  const nodata = view.container.querySelector('path[fill="var(--dashboard-chart-nodata)"]')
  if (!nodata) throw new Error('expected a nodata province')
  fireEvent.click(nodata)
  expect(screen.getByTestId('search')).toHaveTextContent('')
  view.close()
})

it('switches from rate to count and reports the mode change', async () => {
  const view = open({ byCount: false })
  const selector = screen.getByRole('combobox', { name: 'Map layer' })
  expect(selector).toHaveValue('rate')
  await userEvent.selectOptions(selector, 'count')
  expect(view.onModeChange).toHaveBeenCalledWith(true)
  view.close()
})

it('restyles provinces when rows change and reselects when the active province changes', () => {
  const view = open({ data: [makeRow('Chiang Mai', 10, 100)], province: 'Ayutthaya' })
  expect(view.container.querySelector('path[fill="var(--dashboard-chart-rate-4)"]')).toBeInTheDocument()
  view.rerenderMap({ data: [makeRow('Chiang Mai', 5, 50)], province: 'Ayutthaya' })
  expect(view.container.querySelector('path[fill="var(--dashboard-chart-rate-3)"]')).toBeInTheDocument()
  expect(view.container.querySelector('path[fill="var(--dashboard-chart-rate-4)"]')).not.toBeInTheDocument()
  view.rerenderMap({ data: [makeRow('Chiang Mai', 5, 50)], province: 'Chiang Mai' })
  expect(view.container.querySelector('path[stroke-width="2.5"][fill="var(--dashboard-chart-rate-3)"]')).toBeInTheDocument()
  view.close()
})
