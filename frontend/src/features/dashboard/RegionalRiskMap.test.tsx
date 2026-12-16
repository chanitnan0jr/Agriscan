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

function RouteState() {
  return <p data-testid="search">{useLocation().search}</p>
}

function open(byCount = false, province = 'Ayutthaya', query = 'region=Central') {
  const css = Browser.svg
  Reflect.set(Browser, 'svg', true)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const onModeChange = vi.fn()
  const view = render(<LocaleProvider><QueryClientProvider client={client}><MemoryRouter>
    <RegionalRiskMap rows={rows} byCount={byCount} onModeChange={onModeChange} province={province} query={query}
      token="lab-token" scope="own_samples" />
    <RouteState />
  </MemoryRouter></QueryClientProvider></LocaleProvider>)
  return { ...view, onModeChange, close() { view.unmount(); Reflect.set(Browser, 'svg', css) } }
}

afterEach(() => vi.restoreAllMocks())

it('renders local province geometry, styled from current detection rates, and navigates by province', () => {
  const view = open()
  const overlay = view.container.querySelector('.leaflet-overlay-pane')
  expect(overlay?.querySelectorAll('path')).toHaveLength(77)
  const selected = overlay?.querySelector('path[stroke-width="2.5"]')
  expect(selected).toHaveAttribute('fill', 'var(--dashboard-chart-rate-1)')
  expect(overlay?.querySelectorAll('path[fill="var(--dashboard-chart-rate-3)"]')).toHaveLength(1)
  expect(overlay?.querySelectorAll('path[fill="var(--dashboard-chart-rate-2)"]')).toHaveLength(1)
  expect(overlay?.querySelectorAll('path[fill="var(--dashboard-chart-nodata)"]')).toHaveLength(72)
  const chiangMai = overlay?.querySelector('path[fill="var(--dashboard-chart-rate-4)"]')
  if (!chiangMai) throw new Error('expected Chiang Mai boundary')
  fireEvent.click(chiangMai)
  expect(screen.getByTestId('search')).toHaveTextContent('?province=Chiang+Mai')
  expect(screen.getByRole('link', { name: 'OpenStreetMap contributors' })).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright')
  view.close()
})

it('uses count intensity and switches to an environmental layer for the active province', async () => {
  const data = { location: { label: 'Ayutthaya' }, summary: { temperature_c: 29.36, relative_humidity_pct: null,
    precipitation_mm_hour: 0, precipitation_total_mm: 0, soil_temperature_c: 27.5 }, points: [] }
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ status: 'fresh', data }))
  const view = open(true, 'Ayutthaya', 'province=Ayutthaya')
  expect(view.container.querySelector('path[stroke-width="2.5"]')).toHaveAttribute('fill', 'var(--dashboard-chart-heat-0)')
  expect(view.container.querySelector('path[fill="var(--dashboard-chart-count-5)"]')).toBeInTheDocument()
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
  await user.click(screen.getByRole('button', { name: 'Close' }))
  expect(screen.getByRole('button', { name: 'Fullscreen map' })).toBeVisible()
  Object.defineProperty(section, 'requestFullscreen', { configurable: true, value: () => Promise.reject(new Error('not available')) })
  await user.click(screen.getByRole('button', { name: 'Fullscreen map' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Fullscreen is unavailable.')
  const zoomIn = vi.spyOn(LeafletMap.prototype, 'zoomIn')
  const zoomOut = vi.spyOn(LeafletMap.prototype, 'zoomOut')
  const fit = vi.spyOn(LeafletMap.prototype, 'fitBounds')
  await user.click(screen.getByRole('button', { name: 'Reset map view' }))
  expect(fit).toHaveBeenCalledOnce()
  expect(fit.mock.calls[0]?.[0]).toEqual(expect.objectContaining({ _southWest: expect.objectContaining({ lat: 5.6, lng: 97.3 }) }))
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
