import { render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import fixture from './__fixtures__/response.json'
import MycotoxinAnalysis from './MycotoxinAnalysis'

const extraToxins = [
  { toxin_code: 'DON', label: 'Deoxynivalenol', tested_count: 10, positive_count: 1, positive_pct: 10 },
  { toxin_code: 'OTA', label: 'Ochratoxin A', tested_count: 10, positive_count: 3, positive_pct: 30 },
  { toxin_code: 'ZEA', label: 'Zearalenone', tested_count: 10, positive_count: 8, positive_pct: 80 },
]

it('renders the Recharts legacy charts with counts and an accessible sparse heatmap', () => {
  const sections = fixture.sections
  const { container } = render(<LocaleProvider><MycotoxinAnalysis {...sections} toxins={{ distribution: [
    ...sections.toxins.distribution, ...extraToxins,
  ] }} heatmap={{
    ...sections.heatmap, commodities: ['Rice', 'Maize', 'Peanut'],
    cells: [...sections.heatmap.cells, { region: 'Northern', commodity: 'Rice', sample_count: 3, positive_pct: 0 },
      { region: 'Central', commodity: 'Peanut', sample_count: 3, positive_pct: 66.7 }],
  }} /></LocaleProvider>)
  expect(container.querySelectorAll('.recharts-bar')).toHaveLength(3)
  expect(screen.getByText('AFB1')).toBeVisible()

  // Toxin bars are colour-coded by detection-rate band, with a rounded corner.
  const toxinChart = screen.getByRole('region', { name: 'Mycotoxin detections' })
  const toxinBars = toxinChart.querySelectorAll('.recharts-bar-rectangle path')
  expect(Array.from(toxinBars).map((bar) => bar.getAttribute('fill'))).toEqual(['rate-3', 'rate-1', 'rate-2', 'rate-4'].map((level) => `var(--dashboard-chart-${level})`))
  expect(toxinChart.querySelectorAll('.recharts-bar-rectangle rect')).toHaveLength(0)

  // Grid stays horizontal-only in the toxin chart and vertical-only in the commodity chart.
  expect(container.querySelectorAll('.recharts-cartesian-grid-vertical line')).toHaveLength(5)
  expect(container.querySelectorAll('.recharts-cartesian-grid-horizontal line')).toHaveLength(5)
  expect(container.querySelector('.recharts-cartesian-grid line')).toHaveAttribute('stroke', 'var(--dashboard-chart-grid)')

  // Axis ticks, lines and the grid all use the shared colour tokens on every axis.
  expect(Array.from(container.querySelectorAll('.recharts-cartesian-axis-tick-value')).every((t) => t.getAttribute('fill') === 'var(--color-muted)')).toBe(true)
  expect(Array.from(container.querySelectorAll('.recharts-cartesian-axis-line')).every((l) => l.getAttribute('stroke') === 'var(--dashboard-chart-axis)')).toBe(true)
  expect(Array.from(container.querySelectorAll('.recharts-cartesian-grid line')).every((l) => l.getAttribute('stroke') === 'var(--dashboard-chart-grid)')).toBe(true)

  // Axis labels carry the body colour, small font, and exact position.
  const labels = Array.from(container.querySelectorAll('.recharts-label'))
  const toxinLabel = labels.find((item) => item.textContent === 'Detection rate among tested samples (%)')
  expect(toxinLabel).toHaveAttribute('fill', 'var(--color-body)')
  expect(toxinLabel).toHaveAttribute('style', expect.stringContaining('font-size: 11px'))
  expect(toxinLabel).toHaveAttribute('y', '278')
  const commodityLabel = labels.find((item) => item.textContent === 'Total samples')
  expect(commodityLabel).toHaveAttribute('transform', 'rotate(-90, 5, 116.5)')
  expect(commodityLabel).toHaveAttribute('style', expect.stringContaining('text-anchor: middle'))

  // Toxin bars stay rounded, positioned inside their margin, and colour-coded.
  const toxinBar = toxinChart.querySelector('path[fill="var(--dashboard-chart-rate-3)"]')
  expect(toxinBar).toHaveAttribute('x', '70')
  expect(toxinBar?.getAttribute('d')).toContain('A 4,4')

  // Stacked commodity bars split undetected (clear) from detected (rounded), with exact heights.
  const commodityChart = screen.getByRole('region', { name: 'Commodity breakdown' })
  const undetected = commodityChart.querySelector('path[fill="var(--dashboard-chart-clear)"]')
  const detected = commodityChart.querySelector('path[fill="var(--dashboard-chart-detected)"]')
  expect(undetected).toBeInTheDocument()
  expect(detected).toBeInTheDocument()
  expect(Number(undetected?.getAttribute('height'))).toBeCloseTo(148.67)
  expect(detected?.getAttribute('d')).toContain('A 4,4')

  // Heatmap renders headers, zero prevalence without a hotspot ring, and hot cells with a level.
  const heatmap = within(screen.getByRole('table', { name: 'Regional heatmap' }))
  expect(heatmap.getAllByRole('columnheader').map((item) => item.textContent)).toEqual(['Region', 'Rice', 'Maize', 'Peanut'])
  expect(heatmap.getByRole('cell', { name: '0% (3)' }).firstElementChild).not.toHaveAttribute('data-hot')
  expect(heatmap.getByRole('cell', { name: '0% (3)' }).firstElementChild).toHaveAttribute('data-heat', '0')
  expect(heatmap.getByRole('cell', { name: '66.7% (3)' }).firstElementChild).toHaveAttribute('data-hot', '')
  expect(heatmap.getByRole('cell', { name: '66.7% (3)' }).firstElementChild).toHaveAttribute('data-heat', '3')
  expect(heatmap.getAllByRole('cell', { name: '—' })).toHaveLength(2)
  // Heat legend lists every intensity band.
  expect(screen.getByText('15%')).toBeVisible()
  expect(screen.getByText('95%')).toBeVisible()
})

it('keeps the heatmap empty state distinct from recorded zero prevalence', () => {
  const sections = fixture.sections
  render(<LocaleProvider><MycotoxinAnalysis {...sections} toxins={{ distribution: [...sections.toxins.distribution, ...extraToxins] }}
    heatmap={{ regions: [], commodities: [], cells: [] }} /></LocaleProvider>)
  expect(screen.getByText('No data in this section.')).toBeVisible()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
})

it('caps the toxin bar chart at the ten most common toxins', () => {
  const sections = fixture.sections
  const many = Array.from({ length: 12 }, (_, index) => ({
    toxin_code: 'T' + index, label: 'Toxin ' + index, tested_count: 10, positive_count: index, positive_pct: (index + 1) * 5,
  }))
  const { container } = render(<LocaleProvider><MycotoxinAnalysis {...sections} toxins={{ distribution: many }} /></LocaleProvider>)
  const toxinChart = screen.getByRole('region', { name: 'Mycotoxin detections' })
  expect(toxinChart.querySelectorAll('.recharts-bar-rectangle path')).toHaveLength(10)
  expect(container.querySelectorAll('.recharts-bar')).toHaveLength(3)
})

it('only rings the top three detection rates and never a zero cell when few are positive', () => {
  const sections = fixture.sections
  render(<LocaleProvider><MycotoxinAnalysis {...sections} heatmap={{
    regions: ['Northern', 'Central', 'Southern'], commodities: ['Rice'],
    cells: [{ region: 'Northern', commodity: 'Rice', sample_count: 3, positive_pct: 40 },
      { region: 'Central', commodity: 'Rice', sample_count: 3, positive_pct: 0 },
      { region: 'Southern', commodity: 'Rice', sample_count: 3, positive_pct: 0 }],
  }} /></LocaleProvider>)
  const heatmap = within(screen.getByRole('table', { name: 'Regional heatmap' }))
  expect(heatmap.getByRole('cell', { name: '40% (3)' }).firstElementChild).toHaveAttribute('data-hot', '')
  expect(heatmap.getAllByRole('cell', { name: '0% (3)' })[0]?.firstElementChild).not.toHaveAttribute('data-hot')
  expect(heatmap.getAllByRole('cell', { name: '0% (3)' })[1]?.firstElementChild).not.toHaveAttribute('data-hot')
})

it('rings exactly the three highest rates and drops the fourth from the hotspots', () => {
  const sections = fixture.sections
  render(<LocaleProvider><MycotoxinAnalysis {...sections} heatmap={{
    regions: ['East', 'North', 'Central', 'South'], commodities: ['Rice'],
    cells: [{ region: 'East', commodity: 'Rice', sample_count: 3, positive_pct: 10 },
      { region: 'North', commodity: 'Rice', sample_count: 3, positive_pct: 40 },
      { region: 'Central', commodity: 'Rice', sample_count: 3, positive_pct: 30 },
      { region: 'South', commodity: 'Rice', sample_count: 3, positive_pct: 20 }],
  }} /></LocaleProvider>)
  const heatmap = within(screen.getByRole('table', { name: 'Regional heatmap' }))
  const hot = heatmap.getAllByRole('cell').filter((cell) => cell.firstElementChild?.hasAttribute('data-hot'))
  expect(hot).toHaveLength(3)
  expect(heatmap.getByRole('cell', { name: '40% (3)' }).firstElementChild).toHaveAttribute('data-hot', '')
  expect(heatmap.getByRole('cell', { name: '10% (3)' }).firstElementChild).not.toHaveAttribute('data-hot')
})
