import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Browser, latLngBounds, Map as LeafletMap, Polygon, TileLayer, type Layer } from 'leaflet'
import type { ComponentProps } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { useLocale } from '../../shared/i18n/locale'
import ProvinceMap from './ProvinceMap'

const svg = Browser.svg
afterEach(() => {
  Reflect.set(Browser, 'svg', svg)
  vi.restoreAllMocks()
})

it('leaves the page scrollable on touch, keeps pinch zoom, and accepts mouse drags on the same screen', () => {
  Reflect.set(Browser, 'svg', true)
  const fit = vi.spyOn(LeafletMap.prototype, 'fitBounds')
  const { container } = render(<LocaleProvider><ProvinceMap rows={[]} scrollOnTouch /></LocaleProvider>)
  const map = fit.mock.contexts[0]
  const canvas = container.querySelector('.leaflet-container')
  if (!(map instanceof LeafletMap) || !canvas) throw new Error('expected a Leaflet map')

  expect(map.dragging.enabled()).toBe(false)
  expect(map.touchZoom.enabled()).toBe(true)
  expect(canvas).not.toHaveClass('leaflet-touch-drag')

  // Leaflet stops some events on their way up, so the map has to hear a press before its children do.
  const province = container.querySelector('path')
  if (!province) throw new Error('expected a province')
  province.addEventListener('pointerdown', (event) => event.stopPropagation())
  fireEvent.pointerDown(province, { pointerType: 'mouse' })
  expect(map.dragging.enabled()).toBe(true)
  fireEvent.pointerDown(canvas, { pointerType: 'touch' })
  expect(map.dragging.enabled()).toBe(false)
  expect(canvas).not.toHaveClass('leaflet-touch-drag')
  expect(map.touchZoom.enabled()).toBe(true)
})

it('keeps Leaflet touch dragging for the internal atlas', () => {
  Reflect.set(Browser, 'svg', true)
  const fit = vi.spyOn(LeafletMap.prototype, 'fitBounds')
  const { container } = render(<LocaleProvider><ProvinceMap rows={[]} /></LocaleProvider>)
  const map = fit.mock.contexts[0]
  const canvas = container.querySelector('.leaflet-container')
  if (!(map instanceof LeafletMap) || !canvas) throw new Error('expected a Leaflet map')

  expect(canvas).toHaveClass('leaflet-touch-drag', 'leaflet-touch-zoom')
  fireEvent.pointerDown(canvas, { pointerType: 'touch' })
  expect(map.dragging.enabled()).toBe(true)
})

it('asks OpenStreetMap for tiles as its rules demand, and names a province without data by its name alone', () => {
  Reflect.set(Browser, 'svg', true)
  const fit = vi.spyOn(LeafletMap.prototype, 'fitBounds')
  const { container } = render(<LocaleProvider><ProvinceMap rows={[]} /></LocaleProvider>)
  const map = fit.mock.contexts[0]
  const province = container.querySelector('path')
  if (!(map instanceof LeafletMap) || !province) throw new Error('expected a Leaflet map with provinces')
  const layers: Layer[] = []
  map.eachLayer((layer) => layers.push(layer))

  // Without a Referer the tile server refuses the request.
  expect(layers.find((layer) => layer instanceof TileLayer)?.options).toMatchObject({ referrerPolicy: 'strict-origin-when-cross-origin', noWrap: true })
  expect(layers.find((layer) => layer instanceof Polygon)?.getTooltip()?.options.sticky).toBe(true)
  expect(province).not.toHaveAttribute('stroke-dasharray')
  fireEvent.mouseOver(province)
  expect(screen.getByRole('tooltip').textContent).toMatch(/^[A-Z][A-Za-z ]+$/)
})

it('lets go of the map and its listener when the page leaves', () => {
  Reflect.set(Browser, 'svg', true)
  const fit = vi.spyOn(LeafletMap.prototype, 'fitBounds')
  const remove = vi.spyOn(LeafletMap.prototype, 'remove')
  const { container, unmount } = render(<LocaleProvider><ProvinceMap rows={[]} scrollOnTouch /></LocaleProvider>)
  const map = fit.mock.contexts[0]
  const canvas = container.querySelector('.leaflet-container')
  if (!(map instanceof LeafletMap) || !canvas) throw new Error('expected a Leaflet map')

  unmount()
  expect(remove).toHaveBeenCalledOnce()
  const disable = vi.spyOn(map.dragging, 'disable')
  fireEvent.pointerDown(canvas, { pointerType: 'touch' })
  expect(disable).not.toHaveBeenCalled()
})

const country = latLngBounds([5.6, 97.3], [20.5, 105.7])
const songkhla = { province: 'Songkhla', sample_count: 10, positive_count: 4, positive_pct: 40 }

function LocaleButton() {
  const { setLocale } = useLocale()
  return <button type="button" onClick={() => setLocale('th')}>Thai</button>
}

function openMap(props: ComponentProps<typeof ProvinceMap>, width = 640, height = 480) {
  Reflect.set(Browser, 'svg', true)
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(height)
  const fit = vi.spyOn(LeafletMap.prototype, 'fitBounds')
  const tree = (next: typeof props) => <LocaleProvider><ProvinceMap {...next} /><LocaleButton /></LocaleProvider>
  const view = render(tree(props))
  const instance = fit.mock.contexts[0]
  if (!(instance instanceof LeafletMap)) throw new Error('expected a Leaflet map')
  const map = instance

  function shape(name: string) {
    const layers: Layer[] = []
    map.eachLayer((layer) => layers.push(layer))
    const polygon = layers.find((layer) => layer instanceof Polygon && layer.feature?.properties.name === name)
    if (!(polygon instanceof Polygon)) throw new Error(`expected a shape for ${name}`)
    return polygon
  }

  return { map, shape, update: (next: typeof props) => view.rerender(tree(next)) }
}

it.each(['Tak', 'Songkhla', 'Nakhon Sawan'])('fits all of %s between the layer picker, the zoom buttons and the sides of a narrow map', (province) => {
  const { map, shape } = openMap({ rows: [songkhla], selected: [province] }, 296, 416)
  const bounds = shape(province).getBounds()
  const topLeft = map.latLngToContainerPoint(bounds.getNorthWest())
  const bottomRight = map.latLngToContainerPoint(bounds.getSouthEast())
  expect(Math.min(topLeft.x, 296 - bottomRight.x)).toBeGreaterThanOrEqual(23)
  expect(topLeft.y).toBeGreaterThanOrEqual(63)
  expect(416 - bottomRight.y).toBeGreaterThanOrEqual(71)
  expect(map.getBounds().contains(country)).toBe(false)
})

it('jumps back to the whole country, also from the same zoom, when the last choice goes', () => {
  const { map, update } = openMap({ rows: [], selected: ['Songkhla'] })
  map.setView([13, 110], map.getBoundsZoom(country), { animate: false })
  expect(map.getBounds().contains(country)).toBe(false)
  update({ rows: [], selected: [] })
  expect(map.getBounds().contains(country)).toBe(true)
  expect(map.getPane('mapPane')).not.toHaveClass('leaflet-pan-anim')
})

it('fits distant provinces together when the choice changes', () => {
  const { map, shape, update } = openMap({ rows: [songkhla], selected: ['Songkhla'] })
  expect(map.getBounds().contains(shape('Bangkok Metropolis').getBounds())).toBe(false)
  update({ rows: [songkhla], selected: ['Songkhla', 'Bangkok'] })
  expect(map.getBounds().contains(shape('Songkhla').getBounds())).toBe(true)
  expect(map.getBounds().contains(shape('Bangkok Metropolis').getBounds())).toBe(true)
  expect(map.getBounds().contains(country)).toBe(false)
})

it('fits a province with no data using the same name aliases as the colours, up to zoom 8', () => {
  const { map, shape } = openMap({ rows: [], selected: ['กรุงเทพฯ', 'Unknown province'] })
  expect(map.getBounds().contains(shape('Bangkok Metropolis').getBounds())).toBe(true)
  expect(map.getBounds().contains(shape('Songkhla').getBounds())).toBe(false)
  expect(map.getZoom()).toBe(8)
})

it.each([
  ['fresh names', ['Bangkok', 'Songkhla']],
  ['reordered names', ['Songkhla', 'Bangkok']],
  ['equivalent names', ['Bangkok Metropolis', 'song-khla', 'กรุงเทพฯ']],
  ['an unknown name alongside known ones', ['Bangkok', 'Songkhla', 'Unknown province']],
  ['only unknown names', ['Unknown province']],
] as const)('keeps the manually moved view with %s', (_name, selected) => {
  const rows = [songkhla]
  const { map, update } = openMap({ rows, selected: ['Bangkok', 'Songkhla'] })
  map.setView([18, 101], 8, { animate: false })
  const before = map.getBounds()
  update({ rows, selected })
  expect(map.getBounds()).toEqual(before)
})

it.each(['data', 'language', 'count'] as const)('keeps the manually moved view when %s changes', async (change) => {
  const props = { rows: [songkhla], selected: ['Songkhla'] }
  const { map, update } = openMap(props)
  map.setView([18, 101], 8, { animate: false })
  const before = map.getBounds()
  if (change === 'data') update({ ...props, rows: [{ ...songkhla, sample_count: 0 }] })
  if (change === 'count') update({ ...props, countMax: 4 })
  if (change === 'language') await userEvent.click(screen.getByRole('button', { name: 'Thai' }))
  expect(map.getBounds()).toEqual(before)
})

it('jumps synchronously between nearby provinces at the same zoom', () => {
  const { map, shape, update } = openMap({ rows: [], selected: ['Bangkok'] })
  map.setView([14, 100.7], 8, { animate: false })
  const before = map.getCenter()
  update({ rows: [], selected: ['Samut Prakan'] })
  expect(map.getZoom()).toBe(8)
  expect(map.getCenter().lat).toBeLessThan(before.lat)
  expect(map.getBounds().contains(shape('Samut Prakan').getBounds())).toBe(true)
  expect(map.getPane('mapPane')).not.toHaveClass('leaflet-pan-anim')
})

it('closes a hovered tooltip on a jump and lets it open again at the new pointer position', () => {
  const rows = [songkhla]
  const { map, shape, update } = openMap({ rows })
  const province = shape('Songkhla')
  const path = province.getElement()
  if (!path) throw new Error('expected Songkhla boundary')

  fireEvent.mouseOver(path, { clientX: 300, clientY: 240 })
  expect(screen.getByRole('tooltip')).toHaveTextContent('Songkhla')
  const tooltip = province.getTooltip()
  expect(tooltip?.isOpen()).toBe(true)
  update({ rows, selected: ['Songkhla'] })
  expect(map.getBounds().contains(country)).toBe(false)
  expect(tooltip?.isOpen()).toBe(false)
  fireEvent.mouseOver(path, { clientX: 320, clientY: 250 })
  expect(tooltip?.isOpen()).toBe(true)
  expect(screen.getByRole('tooltip')).toHaveTextContent('Songkhla')
})

it('resets to the country with a province chosen and fits again on a new choice', async () => {
  const rows = [songkhla]
  const { map, shape, update } = openMap({ rows, selected: ['Songkhla'] })
  expect(map.getBounds().contains(country)).toBe(false)
  map.setView([13, 110], map.getBoundsZoom(country), { animate: false })
  expect(map.getBounds().contains(country)).toBe(false)
  const path = shape('Bangkok Metropolis').getElement()
  if (!path) throw new Error('expected Bangkok boundary')
  fireEvent.mouseOver(path, { clientX: 300, clientY: 240 })
  const tooltip = shape('Bangkok Metropolis').getTooltip()
  expect(tooltip?.isOpen()).toBe(true)
  await userEvent.click(screen.getByRole('button', { name: 'Reset map view' }))
  expect(tooltip?.isOpen()).toBe(false)
  expect(map.getBounds().contains(country)).toBe(true)
  expect(map.getPane('mapPane')).not.toHaveClass('leaflet-pan-anim')
  update({ rows: [...rows], selected: ['Songkhla'] })
  expect(map.getBounds().contains(country)).toBe(true)
  update({ rows, selected: ['Bangkok'] })
  expect(map.getBounds().contains(shape('Bangkok Metropolis').getBounds())).toBe(true)
  expect(map.getBounds().contains(country)).toBe(false)
})

it('leaves the public map at country scale on mount and keeps its manual and reset controls', async () => {
  const { map, update } = openMap({ rows: [songkhla], scrollOnTouch: true })
  expect(map.getBounds().contains(country)).toBe(true)
  map.setView([18, 101], 8, { animate: false })
  const before = map.getBounds()
  update({ rows: [{ ...songkhla, positive_count: 2 }], scrollOnTouch: true })
  expect(map.getBounds()).toEqual(before)
  await userEvent.click(screen.getByRole('button', { name: 'Reset map view' }))
  expect(map.getBounds().contains(country)).toBe(true)
})
