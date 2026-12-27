import { fireEvent, render, screen } from '@testing-library/react'
import { Browser, Map as LeafletMap, Polygon, TileLayer, type Layer } from 'leaflet'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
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
