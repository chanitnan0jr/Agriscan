import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { LocaleContext } from '../../shared/i18n/locale'
import fixture from './__fixtures__/response.json'
import MycotoxinAnalysis from './MycotoxinAnalysis'

const extraToxins = [
  { toxin_code: 'DON', label: 'Deoxynivalenol', tested_count: 10, positive_count: 1, positive_pct: 10 },
  { toxin_code: 'OTA', label: 'Ochratoxin A', tested_count: 10, positive_count: 3, positive_pct: 30 },
  { toxin_code: 'ZEA', label: 'Zearalenone', tested_count: 10, positive_count: 8, positive_pct: 80 },
]

/** The box of recharts is white and its text takes the colours of the bars: unreadable in the dark theme. */
function expectThemeColours(chart: HTMLElement) {
  expect(chart.querySelector('.recharts-default-tooltip')).toHaveAttribute('style', expect.stringMatching(/background: var\(--color-surface\).* color: var\(--color-body\)/))
  for (const item of chart.querySelectorAll('.recharts-tooltip-item')) expect(item).toHaveAttribute('style', expect.stringContaining('color: var(--color-body)'))
  expect(chart.querySelector('.recharts-tooltip-cursor')).toHaveAttribute('fill', 'var(--dashboard-chart-grid)')
}

it('renders the Recharts legacy charts with counts and an accessible sparse heatmap', () => {
  const sections = fixture.sections
  const { container } = render(<LocaleProvider><MycotoxinAnalysis {...sections} toxins={{ distribution: [
    ...sections.toxins.distribution, ...extraToxins,
  ] }} heatmap={{
    ...sections.heatmap, commodities: ['Rice', 'Maize', 'Peanut'],
    cells: [...sections.heatmap.cells, { region: 'Northern', commodity: 'Rice', sample_count: 3, positive_count: 0, positive_pct: 0 },
      { region: 'Central', commodity: 'Peanut', sample_count: 6, positive_count: 4, positive_pct: 66.7 }],
  }} /></LocaleProvider>)
  expect(container.querySelectorAll('.recharts-bar')).toHaveLength(3)
  expect(screen.getByText('AFB1 *')).toBeVisible()

  // Toxin bars are colour-coded by detection-rate band, with a rounded corner.
  const toxinChart = screen.getByRole('region', { name: 'Top Mycotoxins by Detection Rate' })
  const toxinBars = toxinChart.querySelectorAll('.recharts-bar-rectangle path')
  expect(Array.from(toxinBars).map((bar) => bar.getAttribute('fill'))).toEqual(['critical', 'medium', 'low', 'high'].map((level) => `var(--dashboard-chart-risk-${level})`))
  const toxinList = screen.getByRole('list', { name: 'Top Mycotoxins by Detection Rate' })
  expect(within(toxinList).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    'ZEA: 8/10 (80%)', 'OTA: 3/10 (30%)', 'DON: 1/10 (10%)', 'AFB1: 1/2 (50%)',
  ])
  expect(toxinChart.querySelectorAll('.recharts-bar-rectangle rect')).toHaveLength(0)

  // Grid stays horizontal-only in the toxin chart and vertical-only in the commodity chart.
  expect(container.querySelectorAll('.recharts-cartesian-grid-vertical line')).toHaveLength(5)
  expect(container.querySelectorAll('.recharts-cartesian-grid-horizontal line')).toHaveLength(5)
  expect(container.querySelector('.recharts-cartesian-grid line')).toHaveAttribute('stroke', 'var(--dashboard-chart-grid)')

  // Axis ticks, lines and the grid all use the shared colour tokens on every axis.
  const ticks = Array.from(container.querySelectorAll('.recharts-cartesian-axis-tick-value'))
  expect(ticks.every((t) => t.getAttribute('fill') === 'var(--color-muted)')).toBe(true)
  expect(ticks.every((t) => t.getAttribute('font-weight') === '700' || t.getAttribute('font-weight') === '600')).toBe(true)
  expect(Array.from(container.querySelectorAll('.recharts-cartesian-axis-line')).every((l) => l.getAttribute('stroke') === 'var(--dashboard-chart-axis)')).toBe(true)
  expect(Array.from(container.querySelectorAll('.recharts-cartesian-grid line')).every((l) => l.getAttribute('stroke') === 'var(--dashboard-chart-grid)')).toBe(true)

  // Axis labels carry the body colour, small font, and exact position.
  const labels = Array.from(container.querySelectorAll('.recharts-label'))
  const toxinLabel = labels.find((item) => item.textContent === 'Detection rate among tested samples (%)')
  expect(toxinLabel).toHaveAttribute('fill', 'var(--color-body)')
  expect(toxinLabel).toHaveAttribute('style', expect.stringContaining('font-size: 11px'))
  expect(toxinLabel).toHaveAttribute('style', expect.stringContaining('font-weight: 700'))
  expect(toxinLabel).toHaveAttribute('y', '278')
  const commodityLabel = labels.find((item) => item.textContent === 'Total samples')
  expect(commodityLabel).toHaveAttribute('transform', 'rotate(-90, 5, 116.5)')
  expect(commodityLabel).toHaveAttribute('style', expect.stringContaining('text-anchor: middle'))

  // Toxin bars stay rounded, positioned inside their margin, and colour-coded.
  const toxinBar = toxinChart.querySelector('path[fill="var(--dashboard-chart-risk-high)"]')
  expect(toxinBar).toHaveAttribute('x', '78')
  expect(toxinBar?.getAttribute('d')).toContain('A 6,6')

  // Stacked commodity bars split undetected (clear) from detected (rounded), with exact heights.
  const commodityChart = screen.getByRole('region', { name: 'Sample Coverage & Detection by Commodity' })
  const undetected = commodityChart.querySelector('path[fill="var(--dashboard-chart-clear)"]')
  const detected = commodityChart.querySelector('path[fill="var(--dashboard-chart-risk-critical)"]')
  expect(undetected).toBeInTheDocument()
  expect(detected).toBeInTheDocument()
  expect(Number(undetected?.getAttribute('height'))).toBeCloseTo(148.67)
  expect(detected?.getAttribute('d')).toContain('A 6,6')

  // Heatmap renders headers, zero prevalence without a hotspot ring, and hot cells with a level.
  const heatmap = within(screen.getByRole('table', { name: 'Region × Commodity Detection Intensity' }))
  expect(heatmap.getAllByRole('columnheader').map((item) => item.textContent)).toEqual(['Region', 'Rice', 'Maize', 'Peanut'])
  expect(screen.getByText('Gold Outline = Top 3 Hotspots')).toBeVisible()
  expect(screen.getByRole('heading', { name: 'Region × Commodity Detection Intensity' })).toBeVisible()
  expect(heatmap.getByRole('cell', { name: '0% 0/3 n<5' }).firstElementChild).not.toHaveAttribute('data-hot')
  expect(heatmap.getByRole('cell', { name: '0% 0/3 n<5' }).firstElementChild).toHaveAttribute('data-heat', '0')
  expect(heatmap.getByRole('cell', { name: '66.7% 4/6' }).firstElementChild).toHaveAttribute('data-hot', '')
  expect(heatmap.getByRole('cell', { name: '66.7% 4/6' }).firstElementChild).toHaveAttribute('data-heat', '3')
  // A combination without samples is a beige pill with a dash, never ringed.
  const empty = heatmap.getAllByRole('cell', { name: '—' })
  expect(empty).toHaveLength(2)
  expect(empty[0]?.firstElementChild).toHaveAttribute('data-heat', '0')
  expect(empty[0]?.firstElementChild).not.toHaveAttribute('data-hot')
  // Heat legend lists every intensity band, one swatch each.
  const legend = screen.getByText('Risk Intensity:').parentElement as HTMLElement
  expect(Array.from(legend.querySelectorAll('i[data-heat]')).map((item) => item.getAttribute('data-heat'))).toEqual(['0', '1', '2', '3', '4'])
  expect(legend).toHaveTextContent('1530507595')
  // Every chart heading carries an info hint.
  expect(screen.getByRole('button', { name: /^Chart description: Share of tested samples/ })).toBeVisible()
  expect(screen.getByRole('button', { name: /^Chart description: Total samples per commodity/ })).toBeVisible()
})

it('keeps the heatmap empty state distinct from recorded zero prevalence', () => {
  const sections = fixture.sections
  render(<LocaleProvider><MycotoxinAnalysis {...sections} toxins={{ distribution: [...sections.toxins.distribution, ...extraToxins] }}
    heatmap={{ regions: [], commodities: [], cells: [] }} /></LocaleProvider>)
  expect(screen.getByText('No data in this section.')).toBeVisible()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
})

it('caps the toxin bar chart at ten toxins from the ordered list', () => {
  const sections = fixture.sections
  const many = Array.from({ length: 12 }, (_, index) => ({
    toxin_code: 'T' + index, label: 'Toxin ' + index, tested_count: 20, positive_count: index + 1, positive_pct: (index + 1) * 5,
  }))
  const { container } = render(<LocaleProvider><MycotoxinAnalysis {...sections} toxins={{ distribution: many }} /></LocaleProvider>)
  const toxinChart = screen.getByRole('region', { name: 'Top Mycotoxins by Detection Rate' })
  expect(toxinChart.querySelectorAll('.recharts-bar-rectangle path')).toHaveLength(10)
  expect(container.querySelectorAll('.recharts-bar')).toHaveLength(3)
  expect(within(screen.getByRole('list', { name: 'Top Mycotoxins by Detection Rate' })).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    'T11: 12/20 (60%)', 'T10: 11/20 (55%)', 'T9: 10/20 (50%)', 'T8: 9/20 (45%)', 'T7: 8/20 (40%)',
    'T6: 7/20 (35%)', 'T5: 6/20 (30%)', 'T4: 5/20 (25%)', 'T3: 4/20 (20%)', 'T2: 3/20 (15%)',
  ])
})

it('orders toxin bars and the screen-reader list by rate (5+ tested first, then small groups) without mutating its input', () => {
  const sections = fixture.sections
  const input = [
    { toxin_code: 'ZEA', label: 'Zearalenone', tested_count: 1000, positive_count: 370, positive_pct: 37 },
    { toxin_code: 'TINY100', label: 'Tiny', tested_count: 2, positive_count: 2, positive_pct: 100 },
    { toxin_code: 'OTA', label: 'Ochratoxin A', tested_count: 100, positive_count: 41, positive_pct: 41 },
    { toxin_code: 'TIE-B', label: 'Tie B', tested_count: 50, positive_count: 20, positive_pct: 40 },
    { toxin_code: 'TIE-A', label: 'Tie A', tested_count: 50, positive_count: 20, positive_pct: 40 },
    { toxin_code: 'TIE-MORE', label: 'Tie More', tested_count: 80, positive_count: 32, positive_pct: 40 },
    { toxin_code: 'S-B', label: 'Small B', tested_count: 4, positive_count: 2, positive_pct: 50 },
    { toxin_code: 'S-A', label: 'Small A', tested_count: 4, positive_count: 2, positive_pct: 50 },
  ]
  render(<LocaleProvider><MycotoxinAnalysis {...sections} toxins={{ distribution: input }} /></LocaleProvider>)
  const expectedCodes = ['OTA', 'TIE-MORE', 'TIE-A', 'TIE-B', 'ZEA', 'TINY100', 'S-A', 'S-B']
  expect(Array.from(input).map((row) => row.toxin_code)).toEqual([
    'ZEA', 'TINY100', 'OTA', 'TIE-B', 'TIE-A', 'TIE-MORE', 'S-B', 'S-A',
  ])
  const list = screen.getByRole('list', { name: 'Top Mycotoxins by Detection Rate' })
  expect(within(list).getAllByRole('listitem')).toHaveLength(8)
  expect(within(list).getAllByRole('listitem').map((item) => item.textContent?.split(':')[0])).toEqual(expectedCodes)

  const chart = screen.getByRole('region', { name: 'Top Mycotoxins by Detection Rate' })
  const yTicks = Array.from(chart.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value'))
  expect(yTicks.map((tick) => tick.textContent)).toEqual(['OTA', 'TIE-MORE', 'TIE-A', 'TIE-B', 'ZEA', 'TINY100 *', 'S-A *', 'S-B *'])
  expect(yTicks.map((tick) => Number(tick.getAttribute('y')))).toEqual([...yTicks.map((tick) => Number(tick.getAttribute('y')))].sort((a, b) => a - b))
  expect(Array.from(chart.querySelectorAll('.recharts-bar-rectangle path')).map((bar) => bar.getAttribute('fill-opacity')))
    .toEqual(['1', '1', '1', '1', '1', '0.4', '0.4', '0.4'])
  expect(screen.getByRole('button', { name: /^Chart description: Share of tested samples/ })).toBeVisible()
})

it('only rings the top three detection rates and never a zero cell when few are positive', () => {
  const sections = fixture.sections
  render(<LocaleProvider><MycotoxinAnalysis {...sections} heatmap={{
    regions: ['Northern', 'Central', 'Southern'], commodities: ['Rice'],
    cells: [{ region: 'Northern', commodity: 'Rice', sample_count: 10, positive_count: 4, positive_pct: 40 },
      { region: 'Central', commodity: 'Rice', sample_count: 10, positive_count: 0, positive_pct: 0 },
      { region: 'Southern', commodity: 'Rice', sample_count: 10, positive_count: 0, positive_pct: 0 }],
  }} /></LocaleProvider>)
  const heatmap = within(screen.getByRole('table', { name: 'Region × Commodity Detection Intensity' }))
  expect(heatmap.getByRole('cell', { name: '40% 4/10' }).firstElementChild).toHaveAttribute('data-hot', '')
  expect(heatmap.getAllByRole('cell', { name: '0% 0/10' })[0]?.firstElementChild).not.toHaveAttribute('data-hot')
  expect(heatmap.getAllByRole('cell', { name: '0% 0/10' })[1]?.firstElementChild).not.toHaveAttribute('data-hot')
})

it('rings exactly the three highest rates and drops the fourth from the hotspots', () => {
  const sections = fixture.sections
  render(<LocaleProvider><MycotoxinAnalysis {...sections} heatmap={{
    regions: ['East', 'North', 'Central', 'South'], commodities: ['Rice'],
    cells: [{ region: 'East', commodity: 'Rice', sample_count: 10, positive_count: 1, positive_pct: 10 },
      { region: 'North', commodity: 'Rice', sample_count: 10, positive_count: 4, positive_pct: 40 },
      { region: 'Central', commodity: 'Rice', sample_count: 10, positive_count: 3, positive_pct: 30 },
      { region: 'South', commodity: 'Rice', sample_count: 10, positive_count: 2, positive_pct: 20 }],
  }} /></LocaleProvider>)
  const heatmap = within(screen.getByRole('table', { name: 'Region × Commodity Detection Intensity' }))
  const hot = heatmap.getAllByRole('cell').filter((cell) => cell.firstElementChild?.hasAttribute('data-hot'))
  expect(hot).toHaveLength(3)
  expect(heatmap.getByRole('cell', { name: '40% 4/10' }).firstElementChild).toHaveAttribute('data-hot', '')
  expect(heatmap.getByRole('cell', { name: '10% 1/10' }).firstElementChild).not.toHaveAttribute('data-hot')
})

it.each([
  [15, '0'], [15.1, '1'], [30, '1'], [30.1, '2'], [50, '2'], [50.1, '3'], [75, '3'], [75.1, '4'],
])('colours a cell at %s percent with intensity level %s and shows the percentage as text', (pct, level) => {
  render(<LocaleProvider><MycotoxinAnalysis {...fixture.sections} heatmap={{
    regions: ['East'], commodities: ['Rice'], cells: [{ region: 'East', commodity: 'Rice', sample_count: 7, positive_count: 1, positive_pct: pct }],
  }} /></LocaleProvider>)
  const pill = within(screen.getByRole('table', { name: 'Region × Commodity Detection Intensity' })).getByRole('cell', { name: new RegExp(`^${pct}% \\d+/7$`) }).firstElementChild
  expect(pill).toHaveAttribute('data-heat', level)
  expect(pill).toHaveTextContent(`${pct}%`)
})

it('puts every heatmap row in its own scroll frame so the page never gets wider', () => {
  render(<LocaleProvider><MycotoxinAnalysis {...fixture.sections} /></LocaleProvider>)
  const table = screen.getByRole('table', { name: 'Region × Commodity Detection Intensity' })
  expect(table.className).toBe('dash-heat-table')
  expect(table.parentElement).toHaveClass('db-heat-frame')
  const frame = table.parentElement
  expect(frame).toHaveAttribute('role', 'group')
  expect(frame).toHaveAccessibleName('Region × Commodity Detection Intensity')
  expect(frame).toHaveAttribute('tabindex', '0')
  if (!frame) throw new Error('Expected heatmap frame')
  frame.focus()
  expect(frame).toHaveFocus()
  expect(within(table).getAllByRole('rowheader').map((header) => header.textContent)).toEqual(fixture.sections.heatmap.regions)
})

const small = { region: 'East', commodity: 'Rice', sample_count: 4, positive_count: 4, positive_pct: 100 }

it('shows positive over tested in each heatmap cell and fades groups under 5 samples with an n<5 hint', () => {
  render(<LocaleProvider><MycotoxinAnalysis {...fixture.sections} heatmap={{
    regions: ['East', 'West'], commodities: ['Rice'],
    cells: [small, { region: 'West', commodity: 'Rice', sample_count: 5, positive_count: 2, positive_pct: 40 }],
  }} /></LocaleProvider>)
  const heatmap = within(screen.getByRole('table', { name: 'Region × Commodity Detection Intensity' }))
  const faded = heatmap.getByRole('cell', { name: '100% 4/4 n<5' }).firstElementChild
  expect(faded).toHaveAttribute('data-small', '')
  expect(faded).toHaveTextContent('4/4 n<5')
  const solid = heatmap.getByRole('cell', { name: '40% 2/5' }).firstElementChild
  expect(solid).not.toHaveAttribute('data-small')
  expect(solid).toHaveTextContent('2/5')
  expect(solid).not.toHaveTextContent('n<5')
  expect(screen.getByText(/^n<5: fewer than 5 samples/)).toBeVisible()
})

it('leaves groups under 5 samples out of the top-3 hotspots', () => {
  render(<LocaleProvider><MycotoxinAnalysis {...fixture.sections} heatmap={{
    regions: ['A', 'B', 'C', 'D', 'E'], commodities: ['Rice'],
    cells: [{ ...small, region: 'A' }, { ...small, region: 'B', positive_count: 4, positive_pct: 90 },
      { region: 'C', commodity: 'Rice', sample_count: 10, positive_count: 3, positive_pct: 30 },
      { region: 'D', commodity: 'Rice', sample_count: 5, positive_count: 1, positive_pct: 20 },
      { region: 'E', commodity: 'Rice', sample_count: 20, positive_count: 2, positive_pct: 10 }],
  }} /></LocaleProvider>)
  const heatmap = within(screen.getByRole('table', { name: 'Region × Commodity Detection Intensity' }))
  const hot = heatmap.getAllByRole('cell').filter((cell) => cell.firstElementChild?.hasAttribute('data-hot'))
  expect(hot.map((cell) => cell.textContent)).toEqual(['30% 3/10', '20% 1/5', '10% 2/20'])
})

it('hides the small-group note when every heatmap group has 5 or more samples', () => {
  render(<LocaleProvider><MycotoxinAnalysis {...fixture.sections} heatmap={{
    regions: ['East'], commodities: ['Rice'], cells: [{ ...small, sample_count: 5 }],
  }} /></LocaleProvider>)
  expect(screen.queryByText(/^n<5:/)).not.toBeInTheDocument()
})

it('fades toxin bars tested in fewer than 5 samples, marks them and lists every count for screen readers', () => {
  render(<LocaleProvider><MycotoxinAnalysis {...fixture.sections} toxins={{ distribution: [
    { toxin_code: 'AFB1', label: 'Aflatoxin B1', tested_count: 20, positive_count: 10, positive_pct: 50 },
    { toxin_code: 'DON', label: 'Deoxynivalenol', tested_count: 4, positive_count: 4, positive_pct: 100 },
  ] }} /></LocaleProvider>)
  const chart = screen.getByRole('region', { name: 'Top Mycotoxins by Detection Rate' })
  const bars = Array.from(chart.querySelectorAll('.recharts-bar-rectangle path'))
  expect(bars.map((bar) => bar.getAttribute('fill-opacity'))).toEqual(['1', '0.4'])
  expect(Array.from(chart.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value')).map((tick) => tick.textContent)).toEqual(['AFB1', 'DON *'])
  expect(screen.getByText('AFB1: 10/20 (50%)').closest('ul')).toHaveClass('sr-only')
  expect(screen.getByText('DON: 4/4 (100%)')).toBeInTheDocument()
  expect(screen.getByText(/^\* n<5: fewer than 5 samples/)).toBeVisible()
})

it('shows positive over tested and the rate once in a toxin tooltip with the colours of the theme', async () => {
  const { container } = render(<LocaleProvider><MycotoxinAnalysis {...fixture.sections} toxins={{ distribution: [
    { toxin_code: 'AFB1', label: 'Aflatoxin B1', tested_count: 2000, positive_count: 1000, positive_pct: 50 },
  ] }} /></LocaleProvider>)
  const chart = screen.getByRole('region', { name: 'Top Mycotoxins by Detection Rate' })
  const surface = chart.querySelector('.recharts-wrapper') as HTMLElement
  fireEvent.mouseMove(surface, { clientX: 120, clientY: 116 })
  const tooltip = container.querySelector('.recharts-tooltip-wrapper')
  await waitFor(() => expect(tooltip).toHaveTextContent(/^AFB1Detection rate : 50% \(1,000\/2,000\)$/))
  expectThemeColours(chart)
})

it('shows the counts of a commodity in a tooltip with the colours of the theme', async () => {
  render(<LocaleProvider><MycotoxinAnalysis {...fixture.sections} /></LocaleProvider>)
  const chart = screen.getByRole('region', { name: 'Sample Coverage & Detection by Commodity' })
  fireEvent.mouseMove(chart.querySelector('.recharts-wrapper') as HTMLElement, { clientX: 200, clientY: 116 })
  await waitFor(() => expect(chart.querySelector('.recharts-tooltip-wrapper')).toHaveTextContent(/^RiceDetected : \d+No detection : \d+$/))
  expectThemeColours(chart)
})

it('shows no star or note when every toxin was tested in at least 5 samples', () => {
  render(<LocaleProvider><MycotoxinAnalysis {...fixture.sections} toxins={{ distribution: [
    { toxin_code: 'AFB1', label: 'Aflatoxin B1', tested_count: 5, positive_count: 1, positive_pct: 20 },
  ] }} /></LocaleProvider>)
  expect(screen.queryByText('AFB1 *')).not.toBeInTheDocument()
  expect(screen.queryByText(/^\* n<5/)).not.toBeInTheDocument()
})

it('explains small groups in Thai', () => {
  render(<LocaleContext value={{ locale: 'th', setLocale: () => undefined }}><MycotoxinAnalysis {...fixture.sections} heatmap={{
    regions: ['East'], commodities: ['Rice'], cells: [small],
  }} /></LocaleContext>)
  expect(screen.getByText(/^n<5: มีตัวอย่างน้อยกว่า 5 ตัวอย่าง/)).toBeVisible()
  expect(screen.getByRole('cell', { name: '100% 4/4 n<5' })).toBeVisible()
  expect(screen.getByRole('table', { name: 'ความเข้มการตรวจพบตามภูมิภาคและชนิดสินค้า' }).parentElement).toHaveAttribute('aria-label', 'ความเข้มการตรวจพบตามภูมิภาคและชนิดสินค้า')
  expect(screen.getByRole('table', { name: 'ความเข้มการตรวจพบตามภูมิภาคและชนิดสินค้า' }).parentElement).toHaveAttribute('role', 'group')
})
