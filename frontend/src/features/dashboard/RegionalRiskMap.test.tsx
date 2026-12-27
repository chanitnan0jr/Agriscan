import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Browser, latLngBounds, Map as LeafletMap } from 'leaflet'
import { MemoryRouter, useLocation, useSearchParams } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { useLocale } from '../../shared/i18n/locale'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { DashboardFilters } from './DashboardFilters'
import { parseDashboardCriteria } from './dashboardCriteria'
import RegionalRiskMap from './RegionalRiskMap'
import RegionalRiskRanking from './RegionalRiskRanking'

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

function ToThai() {
  const { setLocale } = useLocale()
  return <button type="button" onClick={() => setLocale('th')}>to-th</button>
}

type Options = { byCount?: boolean; province?: string[]; query?: string; data?: typeof rows }

function jsx({ byCount = false, province = ['Ayutthaya'], query = 'region=Central', data = rows }: Options, onModeChange: () => void) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <LocaleProvider><QueryClientProvider client={client}><MemoryRouter>
    <RegionalRiskMap rows={data} byCount={byCount} onModeChange={onModeChange} province={province} query={query}
      token="lab-token" scope="own_samples" />
    <RouteState />
    <ToThai />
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

const regional = {
  provinces: [makeRow('Songkhla', 10, 100), makeRow('Chiang Mai', 3, 30), makeRow('Bangkok', 5, 50)],
  regions: [],
}
const country = latLngBounds([5.6, 97.3], [20.5, 105.7])
const songkhla = latLngBounds([6.2979, 100.0306], [7.9388, 101.1056])
const chiangMai = latLngBounds([17.2494, 98.0835], [20.1528, 99.5902])

function RoutedAtlas() {
  const [search, setSearch] = useSearchParams()
  const { criteria, query, valid } = parseDashboardCriteria(search)
  return <>
    <DashboardFilters criteria={criteria} valid={valid} onApply={setSearch} />
    <RegionalRiskMap rows={regional.provinces} province={criteria.province} query={query} scope="own_samples"
      token="lab-token" byCount={false} onModeChange={() => {}} />
    <RegionalRiskRanking regional={regional} province={criteria.province} query={query} byCount={false} />
    <RouteState />
  </>
}

it.each(['map', 'ranking', 'chip', 'clear filters'] as const)('fits the province choice from the URL after using the %s', async (control) => {
  const css = Browser.svg
  Reflect.set(Browser, 'svg', true)
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(640)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(480)
  const fit = vi.spyOn(LeafletMap.prototype, 'fitBounds')
  const view = render(<LocaleProvider><MemoryRouter initialEntries={['/dashboard?province=Songkhla']}>
    <RoutedAtlas />
  </MemoryRouter></LocaleProvider>)
  try {
    const map = fit.mock.contexts[0]
    if (!(map instanceof LeafletMap)) throw new Error('expected a Leaflet map')
    expect(map.getBounds().contains(songkhla)).toBe(true)
    expect(map.getBounds().contains(chiangMai)).toBe(false)
    const user = userEvent.setup()
    if (control === 'map') {
      const province = view.container.querySelector('path[fill="var(--dashboard-chart-risk-medium)"]')
      if (!province) throw new Error('expected Chiang Mai boundary')
      fireEvent.click(province)
    }
    if (control === 'ranking') await user.click(screen.getByRole('link', { name: /Chiang Mai/ }))
    if (control === 'chip') await user.click(screen.getByRole('button', { name: 'Remove Songkhla' }))
    if (control === 'clear filters') await user.click(screen.getByRole('link', { name: 'Clear filters' }))

    if (control === 'map' || control === 'ranking') {
      expect(screen.getByTestId('search')).toHaveTextContent('?province=Chiang+Mai&province=Songkhla')
      expect(map.getBounds().contains(songkhla)).toBe(true)
      expect(map.getBounds().contains(chiangMai)).toBe(true)
    } else {
      expect(screen.getByTestId('search')).toBeEmptyDOMElement()
      expect(screen.queryByRole('button', { name: 'Remove Songkhla' })).not.toBeInTheDocument()
      expect(map.getBounds().contains(country)).toBe(true)
    }
  } finally {
    view.unmount()
    Reflect.set(Browser, 'svg', css)
  }
})

it('renders local province geometry, styled from current detection rates, and navigates by province', () => {
  const view = open()
  const overlay = view.container.querySelector('.leaflet-overlay-pane')
  expect(overlay?.querySelectorAll('path')).toHaveLength(77)
  const selected = overlay?.querySelector('path[stroke-width="2.5"]')
  expect(selected).toHaveAttribute('fill', 'var(--dashboard-chart-risk-none)')
  expect(selected).toHaveAttribute('stroke', 'var(--dashboard-chart-selected)')
  expect(overlay?.querySelector('path[stroke="var(--dashboard-chart-outline)"]')).toBeInTheDocument()
  expect(overlay?.querySelectorAll('path[fill="var(--dashboard-chart-risk-high)"]')).toHaveLength(1)
  expect(overlay?.querySelectorAll('path[fill="var(--dashboard-chart-risk-medium)"]')).toHaveLength(1)
  expect(overlay?.querySelectorAll('path[fill="var(--dashboard-chart-nodata)"]')).toHaveLength(72)
  const chiangMai = overlay?.querySelector('path[fill="var(--dashboard-chart-risk-critical)"]')
  if (!chiangMai) throw new Error('expected Chiang Mai boundary')
  fireEvent.mouseOver(chiangMai)
  expect(view.container.querySelector('.leaflet-tooltip')).toHaveTextContent('Chiang Mai · 100% · 10/10')
  fireEvent.click(chiangMai)
  expect(screen.getByTestId('search')).toHaveTextContent('?region=Central&province=Chiang+Mai')
  expect(screen.getByRole('link', { name: 'OpenStreetMap contributors' })).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright')

  // The legend lists every risk level, none first, in order, with matching dots.
  const legend = within(screen.getByText('Risk severity').parentElement as HTMLElement)
  expect(legend.getAllByText(/^(None|Low|Medium|High|Critical)$/).map((item) => item.textContent)).toEqual(['None', 'Low', 'Medium', 'High', 'Critical'])
  expect(view.container.querySelectorAll('.db-legend i[data-level]')).toHaveLength(5)
  expect(screen.getByText('Surveillance Metadata')).toBeVisible()
  expect(screen.getByText('Color mapped to % detection rate per province')).toHaveClass('db-sub-strong')
  expect(screen.getByRole('heading', { name: 'Regional Risk Atlas' })).toBeVisible()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  view.close()
})

it('uses count intensity and keeps it, its legend and the ranking when a weather value is shown for the active province', async () => {
  const data = { location: { label: 'Ayutthaya' }, summary: { temperature_c: 29.36, relative_humidity_pct: null,
    precipitation_mm_hour: 0, precipitation_total_mm: 0, soil_temperature_c: 27.5 }, points: [] }
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ status: 'fresh', data }))
  const fit = vi.spyOn(LeafletMap.prototype, 'fitBounds')
  const view = open({ byCount: true, province: ['Ayutthaya'], query: 'province=Ayutthaya' })
  const map = fit.mock.contexts[0]
  if (!(map instanceof LeafletMap)) throw new Error('expected a Leaflet map')
  map.setView([18, 101], 8, { animate: false })
  const bounds = map.getBounds()
  expect(view.container.querySelector('path[stroke-width="2.5"]')).toHaveAttribute('fill', 'var(--dashboard-chart-heat-0)')
  expect(view.container.querySelector('path[fill="var(--dashboard-chart-count-5)"]')).toBeInTheDocument()
  expect(view.container.querySelector('path[fill="var(--dashboard-chart-count-3)"]')).toBeInTheDocument()
  expect(view.container.querySelector('path[fill="var(--dashboard-chart-count-2)"]')).toBeInTheDocument()
  // The count legend lists all five intensity swatches.
  expect(Array.from(view.container.querySelectorAll('.db-legend i[data-count]')).map((item) => item.getAttribute('data-count'))).toEqual(['1', '2', '3', '4', '5'])
  const selector = screen.getByRole('combobox', { name: 'Map layer' })
  expect(selector).toHaveValue('count')
  const colors = () => Array.from(view.container.querySelectorAll('.leaflet-overlay-pane path')).map((path) => path.getAttribute('fill'))
  const before = colors()
  await userEvent.selectOptions(selector, 'temperature_c')
  expect(selector).toHaveValue('temperature_c')
  expect(view.onModeChange).not.toHaveBeenCalled()
  expect(colors()).toEqual(before)
  expect(map.getBounds()).toEqual(bounds)
  expect(screen.getByText('Color mapped to positive sample count per province')).toHaveClass('db-sub-strong')
  expect(view.container.querySelectorAll('.db-legend i[data-count]')).toHaveLength(5)
  expect(await screen.findByText('29.36')).toBeVisible()
  expect(fetch).toHaveBeenCalledWith('/api/v1/dashboard/weather?province=Ayutthaya', expect.any(Object))
  expect(await screen.findByText('Air temperature (°C)', { selector: 'p' })).toBeVisible()
  await userEvent.selectOptions(selector, 'relative_humidity_pct')
  expect(screen.getByText('—')).toBeVisible()
  expect(screen.getByText('Humidity (%)', { selector: 'p' })).toBeVisible()
  view.close()
})

it('keeps the detection rate colours under a weather value, and goes back from it to the rate', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ status: 'fresh', data: null }))
  const view = open({ province: ['Chiang Mai'] })
  const selector = screen.getByRole('combobox', { name: 'Map layer' })
  await userEvent.selectOptions(selector, 'temperature_c')
  expect(view.container.querySelector('path[stroke-width="2.5"]')).toHaveAttribute('fill', 'var(--dashboard-chart-risk-critical)')
  expect(view.container.querySelectorAll('.db-legend i[data-level]')).toHaveLength(5)
  expect(screen.getByText('Color mapped to % detection rate per province')).toHaveClass('db-sub-strong')
  expect(view.onModeChange).not.toHaveBeenCalled()
  expect(screen.getByText(/^NASA POWER/)).toBeVisible()
  await userEvent.selectOptions(selector, 'rate')
  expect(view.onModeChange).toHaveBeenCalledExactlyOnceWith(false)
  expect(selector).toHaveValue('rate')
  expect(screen.queryByText(/^NASA POWER/)).not.toBeInTheDocument()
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
  const fit = vi.spyOn(LeafletMap.prototype, 'fitBounds')
  const view = open()
  const map = fit.mock.contexts[0]
  if (!(map instanceof LeafletMap)) throw new Error('expected a Leaflet map')
  map.setView([18, 101], 8, { animate: false })
  const bounds = map.getBounds()
  const section = screen.getByRole('region', { name: 'Regional Risk Atlas' }).closest<HTMLElement>('[data-map-shell]') as HTMLElement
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
  expect(map.getBounds()).toEqual(bounds)
  await user.click(screen.getByRole('button', { name: 'Close' }))
  expect(screen.getByRole('button', { name: 'Fullscreen map' })).toBeVisible()
  Object.defineProperty(section, 'requestFullscreen', { configurable: true, value: () => Promise.reject(new Error('not available')) })
  await user.click(screen.getByRole('button', { name: 'Fullscreen map' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Fullscreen is unavailable.')
  const zoomIn = vi.spyOn(LeafletMap.prototype, 'zoomIn')
  const zoomOut = vi.spyOn(LeafletMap.prototype, 'zoomOut')
  fit.mockClear()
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
  const view = open({ province: [] })
  const map = fit.mock.instances[0] as unknown as LeafletMap & { options: { scrollWheelZoom: boolean; zoomAnimation: boolean; zoomControl: boolean } }
  expect(map.options.scrollWheelZoom).toBe(false)
  expect(map.options.zoomAnimation).toBe(false)
  expect(map.options.zoomControl).toBe(false)
  // Fit is called once on mount by mountMap.
  expect(fit).toHaveBeenCalledTimes(1)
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
  expect(view.container.querySelector('path[fill="var(--dashboard-chart-risk-high)"]')).toBeInTheDocument()
  expect(view.container.querySelector('path[fill="var(--dashboard-chart-risk-critical)"]')).toBeInTheDocument()
  expect(view.container.querySelector('path[fill="var(--dashboard-chart-risk-medium)"]')).toBeInTheDocument()
  view.close()
})

it('maps the Thai short name and the bare English name of Bangkok', () => {
  const short = open({ data: [makeRow('กรุงเทพฯ', 2, 25)] })
  expect(short.container.querySelector('path[fill="var(--dashboard-chart-risk-medium)"]')).toBeInTheDocument()
  short.close()
  const bare = open({ data: [makeRow('Bangkok', 10, 75)] })
  expect(bare.container.querySelector('path[fill="var(--dashboard-chart-risk-critical)"]')).toBeInTheDocument()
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
  const view = open({ data: [makeRow('Chiang Mai', 10, 100)], province: ['Ayutthaya'] })
  expect(view.container.querySelector('path[fill="var(--dashboard-chart-risk-critical)"]')).toBeInTheDocument()
  view.rerenderMap({ data: [makeRow('Chiang Mai', 5, 50)], province: ['Ayutthaya'] })
  expect(view.container.querySelector('path[fill="var(--dashboard-chart-risk-high)"]')).toBeInTheDocument()
  expect(view.container.querySelector('path[fill="var(--dashboard-chart-risk-critical)"]')).not.toBeInTheDocument()
  view.rerenderMap({ data: [makeRow('Chiang Mai', 5, 50)], province: ['Chiang Mai'] })
  expect(view.container.querySelector('path[stroke-width="2.5"][fill="var(--dashboard-chart-risk-high)"]')).toBeInTheDocument()
  view.close()
})

it('fills provinces by the shared four-level scale at the 25, 50 and 75 boundaries', () => {
  const view = open({ province: [], data: [
    makeRow('Bangkok', 0, 24.9), makeRow('Chiang Mai', 0, 25), makeRow('Chiang Rai', 0, 49.9),
    makeRow('Khon Kaen', 0, 50), makeRow('Ayutthaya', 0, 74.9), makeRow('Phuket', 0, 75),
  ] })
  const count = (level: string) => view.container.querySelectorAll(`path[fill="var(--dashboard-chart-risk-${level})"]`).length
  expect([count('low'), count('medium'), count('high'), count('critical')]).toEqual([1, 2, 2, 1])
  view.close()
})

it('fills exactly 0% in the none grey and 0.1% as low', () => {
  const view = open({ province: [], data: [makeRow('Bangkok', 0, 0), makeRow('Chiang Mai', 1, 0.1)] })
  const count = (level: string) => view.container.querySelectorAll(`path[fill="var(--dashboard-chart-risk-${level})"]`).length
  expect([count('none'), count('low')]).toEqual([1, 1])
  view.close()
})

it('outlines every selected province and toggles a clicked one while keeping Region', () => {
  const view = open({ province: ['Chiang Mai', 'Chiang Rai'], query: 'region=Central&province=Chiang+Mai&province=Chiang+Rai' })
  expect(view.container.querySelectorAll('path[stroke-width="2.5"]')).toHaveLength(2)
  const selected = view.container.querySelector('path[stroke-width="2.5"][fill="var(--dashboard-chart-risk-critical)"]')
  if (!selected) throw new Error('expected Chiang Mai boundary')
  fireEvent.click(selected)
  expect(screen.getByTestId('search')).toHaveTextContent('?region=Central&province=Chiang+Rai')
  view.close()
})

it('shows the layer picker as a pill and describes the count and weather layers', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ status: 'fresh', data: null }))
  const view = open()
  expect(screen.getByRole('combobox', { name: 'Map layer' }).closest('.db-map-pill')).toBeInTheDocument()
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Map layer' }), 'count')
  expect(view.onModeChange).toHaveBeenCalledWith(true)
  view.rerenderMap({ byCount: true })
  expect(screen.getByText('Color mapped to positive sample count per province')).toBeVisible()
  expect(screen.getByText('Positive samples', { selector: '.db-legend-title' })).toBeVisible()
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Map layer' }), 'soil_temperature_c')
  expect(screen.getByText('Color mapped to positive sample count per province', { selector: '.db-sub-strong' })).toBeVisible()
  view.close()
})

it('fades and dashes provinces under 5 samples and adds n<5 to their tooltip, but not at exactly 5', async () => {
  const sized = (province: string, sample_count: number) => ({ ...makeRow(province, 1, 25), sample_count })
  const view = open({ province: [], data: [sized('Chiang Mai', 4), sized('Chiang Rai', 5)] })
  const paths = Array.from(view.container.querySelectorAll('.leaflet-overlay-pane path'))
  const small = paths.filter((path) => path.getAttribute('stroke-dasharray') === '3 3')
  expect(small).toHaveLength(1)
  expect(small[0]).toHaveAttribute('fill-opacity', '0.4')
  const solid = paths.filter((path) => path.getAttribute('fill') === 'var(--dashboard-chart-risk-medium)' && path !== small[0])
  expect(solid).toHaveLength(1)
  expect(solid[0]).toHaveAttribute('fill-opacity', '0.72')
  expect(solid[0]).not.toHaveAttribute('stroke-dasharray')
  fireEvent.mouseOver(small[0] as Element)
  const tip = () => Array.from(view.container.querySelectorAll('.leaflet-tooltip')).map((item) => item.textContent)
  expect(tip()).toEqual(['Chiang Mai · 25% · 1/4 · n<5'])
  fireEvent.mouseOut(small[0] as Element)
  fireEvent.mouseOver(solid[0] as Element)
  // Leaflet fades a closing tooltip out over 200 ms when the DOM exposes WebKitCSSMatrix (jsdom >= 31.1, every browser).
  await waitFor(() => expect(tip()).toEqual(['Chiang Rai · 25% · 1/5']))
  view.close()
})

it('keeps the provinces out of the tab order each time the layer is drawn, and the controls in it', async () => {
  const view = open()
  // Returns the paths, so that the next step can prove that it looked at new ones.
  const expectNewPathsOutOfTabOrder = (before: Element[]) => {
    const paths = Array.from(view.container.querySelectorAll('.leaflet-overlay-pane path'))
    expect(paths).toHaveLength(77)
    for (const path of paths) {
      expect(path).toHaveAttribute('tabindex', '-1')
      expect(before.includes(path)).toBe(false)
    }
    return paths
  }
  const opened = expectNewPathsOutOfTabOrder([])

  expect(view.container.querySelector('.leaflet-container')).toHaveAttribute('tabindex', '0')
  for (const name of ['Reset map view', 'Zoom out', 'Zoom in', 'Fullscreen map']) {
    expect(screen.getByRole('button', { name })).not.toHaveAttribute('tabindex')
  }
  expect(screen.getByRole('combobox', { name: 'Map layer' })).not.toHaveAttribute('tabindex')
  for (const name of ['Leaflet', 'OpenStreetMap contributors']) {
    expect(screen.getByRole('link', { name })).not.toHaveAttribute('tabindex')
  }

  // The mouse still shows the tooltip and chooses the province, which changes the query and draws the layer again.
  const chiangMai = view.container.querySelector('path[fill="var(--dashboard-chart-risk-critical)"]')
  if (!chiangMai) throw new Error('expected Chiang Mai boundary')
  fireEvent.mouseOver(chiangMai)
  expect(view.container.querySelector('.leaflet-tooltip')).toHaveTextContent('Chiang Mai · 100% · 10/10')
  fireEvent.click(chiangMai)
  expect(screen.getByTestId('search')).toHaveTextContent('?region=Central&province=Chiang+Mai')
  const next = { query: 'region=Central&province=Chiang+Mai', province: ['Ayutthaya', 'Chiang Mai'] }
  view.rerenderMap(next)
  const clicked = expectNewPathsOutOfTabOrder(opened)
  expect(view.container.querySelectorAll('path[stroke-width="2.5"]')).toHaveLength(2)

  view.rerenderMap({ ...next, data: [...rows, makeRow('Phuket', 4, 80)] })
  const refreshed = expectNewPathsOutOfTabOrder(clicked)

  await userEvent.click(screen.getByRole('button', { name: 'to-th' }))
  expectNewPathsOutOfTabOrder(refreshed)
  view.close()
})
