import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Browser } from 'leaflet'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import PublicProvinceMap from './PublicProvinceMap'

const regular = { province: 'Bangkok Metropolis', sample_count: 5, positive_count: 1, positive_pct: 20 }
const small = { province: 'Chiang Mai', sample_count: 4, positive_count: 1, positive_pct: 25 }
const zero = { province: 'Phrae', sample_count: 5, positive_count: 0, positive_pct: 0 }

function CurrentLocation() {
  const { pathname, search } = useLocation()
  return <p>{pathname}{search}</p>
}

function page(locale: Locale, rows = [regular, small, zero]) {
  return <MemoryRouter initialEntries={['/dashboard?keep=1']}>
    <LocaleContext value={{ locale, setLocale: vi.fn() }}>
      <PublicProvinceMap rows={rows} />
    </LocaleContext>
    <CurrentLocation />
  </MemoryRouter>
}

function pathWithFill(container: HTMLElement, token: string) {
  const path = container.querySelector(`path[fill="var(--dashboard-chart-${token})"]`)
  if (!path) throw new Error(`Missing province with fill ${token}`)
  return path
}

let svg: boolean
beforeEach(() => {
  svg = Browser.svg
  Reflect.set(Browser, 'svg', true)
})
afterEach(() => { Reflect.set(Browser, 'svg', svg) })

it('names the scale and table, and distinguishes a small rate, a zero rate, and missing data', async () => {
  const { container } = render(page('en'))
  const region = screen.getByRole('region', { name: 'Thailand detection map' })
  expect(region).toHaveAccessibleDescription('The provinces table below has the same numbers.')
  expect(within(region).getByText('Color mapped to % detection rate per province')).toBeVisible()
  for (const text of ['None (0%)', 'Low', 'Medium', 'High', 'Critical', 'Fewer than 5 samples (n<5)', 'No data']) {
    expect(within(region).getByText(text)).toBeVisible()
  }
  expect(within(region).getByText('Critical').querySelector('i')).toHaveAttribute('style', 'background: var(--dashboard-chart-risk-critical);')

  const user = userEvent.setup()
  const zoom = await within(region).findByRole('button', { name: 'Zoom in' })
  within(region).getByRole('link', { name: 'OpenStreetMap contributors' }).focus()
  await user.tab()
  expect(within(region).getByRole('button', { name: 'Reset map view' })).toHaveFocus()
  await user.tab()
  expect(within(region).getByRole('button', { name: 'Zoom out' })).toHaveFocus()
  await user.tab()
  expect(zoom).toHaveFocus()

  expect(container.querySelector('.leaflet-container')).toHaveAttribute('tabindex', '0')
  const paths = container.querySelectorAll('.leaflet-overlay-pane path')
  expect(paths).toHaveLength(77)
  for (const path of paths) expect(path).toHaveAttribute('tabindex', '-1')
  const faded = pathWithFill(container, 'risk-medium')
  expect(faded).toHaveAttribute('fill-opacity', '0.4')
  expect(faded).toHaveAttribute('stroke-dasharray', '3 3')
  const solid = pathWithFill(container, 'risk-low')
  expect(solid).toHaveAttribute('fill-opacity', '0.72')
  expect(solid).not.toHaveAttribute('stroke-dasharray')
  const none = pathWithFill(container, 'risk-none')
  expect(none).not.toHaveAttribute('stroke-dasharray')
  const missing = pathWithFill(container, 'nodata')
  expect(missing).toHaveAttribute('fill-opacity', '0.24')
  expect(missing).toHaveAttribute('stroke-dasharray', '1 2')

  fireEvent.mouseOver(faded)
  expect(screen.getByRole('tooltip').textContent).toBe('Chiang Mai · 25% · 1/4 · n<5')
  fireEvent.click(faded)
  expect(screen.getByText('/dashboard?keep=1')).toBeVisible()
  fireEvent.mouseOut(faded)
  fireEvent.mouseOver(none)
  await waitFor(() => expect(screen.getByRole('tooltip').textContent).toBe('Phrae · 0% · 0/5'))
  fireEvent.mouseOut(none)
  fireEvent.mouseOver(missing)
  await waitFor(() => expect(screen.getByRole('tooltip').textContent).toBe('Mae Hong Son · No data'))
})

it('repaints and replaces tooltips on a snapshot refresh and after a language change', async () => {
  const { container, rerender } = render(page('en'))
  await screen.findByRole('button', { name: 'Zoom in' })
  const previous = pathWithFill(container, 'risk-low')
  fireEvent.mouseOver(previous)
  expect(screen.getByRole('tooltip').textContent).toBe('Bangkok Metropolis · 20% · 1/5')

  const refreshed = [{ ...regular, positive_count: 4, positive_pct: 80 }, small, zero]
  rerender(page('en', refreshed))
  expect(previous).not.toBeInTheDocument()
  expect(container.querySelector('path[fill="var(--dashboard-chart-risk-low)"]')).toBeNull()
  const updated = pathWithFill(container, 'risk-critical')
  fireEvent.mouseOver(updated)
  await waitFor(() => expect(screen.getByRole('tooltip').textContent).toBe('Bangkok Metropolis · 80% · 4/5'))

  rerender(page('th', refreshed))
  expect(updated).not.toBeInTheDocument()
  const region = screen.getByRole('region', { name: 'แผนที่การตรวจพบในประเทศไทย' })
  expect(region).toHaveAccessibleDescription('ตารางรายจังหวัดด้านล่างแสดงตัวเลขเดียวกัน')
  expect(within(region).getByText('ระบายสีตามอัตราการตรวจพบ (%) รายจังหวัด')).toBeVisible()
  expect(within(region).getByText('วิกฤต')).toBeVisible()
  expect(within(region).getByText('น้อยกว่า 5 ตัวอย่าง (n<5)')).toBeVisible()
  fireEvent.mouseOver(pathWithFill(container, 'nodata'))
  await waitFor(() => expect(screen.getByRole('tooltip').textContent).toBe('Mae Hong Son · ไม่มีข้อมูล'))
  expect(screen.queryByText(/Mae Hong Son · No data/)).toBeNull()
  fireEvent.mouseOut(pathWithFill(container, 'nodata'))
  fireEvent.mouseOver(pathWithFill(container, 'risk-critical'))
  await waitFor(() => expect(screen.getByRole('tooltip').textContent).toBe('Bangkok Metropolis · 80% · 4/5'))
})

it('reserves single-finger gestures for page scrolling on the public map', async () => {
  const { container } = render(page('en'))
  await screen.findByRole('button', { name: 'Zoom in' })
  const canvas = container.querySelector('.leaflet-container')
  if (!canvas) throw new Error('expected a Leaflet map')

  expect(canvas).toHaveClass('leaflet-touch-zoom')
  expect(canvas).not.toHaveClass('leaflet-touch-drag')
  fireEvent.pointerDown(canvas, { pointerType: 'mouse' })
  expect(canvas).toHaveClass('leaflet-touch-drag')
  fireEvent.pointerDown(canvas, { pointerType: 'touch' })
  expect(canvas).not.toHaveClass('leaflet-touch-drag')
  expect(canvas).toHaveClass('leaflet-touch-zoom')
})

it('shows the localized empty state without creating a map', () => {
  const { container } = render(page('en', []))
  const region = screen.getByRole('region', { name: 'Thailand detection map' })
  expect(within(region).getByText('No published data in this section.')).toBeVisible()
  expect(within(region).queryByRole('button', { name: 'Zoom in' })).toBeNull()
  expect(container.querySelector('.leaflet-container')).toBeNull()
})
