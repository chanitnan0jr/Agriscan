import { render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import fixture from './__fixtures__/response.json'
import MycotoxinAnalysis from './MycotoxinAnalysis'

it('renders the Recharts legacy charts with counts and an accessible sparse heatmap', () => {
  const sections = fixture.sections
  const { container } = render(<LocaleProvider><MycotoxinAnalysis {...sections} toxins={{ distribution: [
    ...sections.toxins.distribution,
    { toxin_code: 'DON', label: 'Deoxynivalenol', tested_count: 10, positive_count: 1, positive_pct: 10 },
    { toxin_code: 'OTA', label: 'Ochratoxin A', tested_count: 10, positive_count: 3, positive_pct: 30 },
    { toxin_code: 'ZEA', label: 'Zearalenone', tested_count: 10, positive_count: 8, positive_pct: 80 },
  ] }} heatmap={{
    ...sections.heatmap, commodities: ['Rice', 'Maize', 'Peanut'],
    cells: [...sections.heatmap.cells, { region: 'Northern', commodity: 'Rice', sample_count: 3, positive_pct: 0 },
      { region: 'Central', commodity: 'Peanut', sample_count: 3, positive_pct: 66.7 }],
  }} /></LocaleProvider>)
  expect(container.querySelectorAll('.recharts-bar')).toHaveLength(3)
  expect(screen.getByText('AFB1')).toBeVisible()
  const bars = screen.getByRole('region', { name: 'Mycotoxin detections' }).querySelectorAll('.recharts-bar-rectangle path')
  expect(Array.from(bars).map((bar) => bar.getAttribute('fill'))).toEqual(['rate-3', 'rate-1', 'rate-2', 'rate-4'].map((level) => `var(--dashboard-chart-${level})`))
  const heatmap = within(screen.getByRole('table', { name: 'Regional heatmap' }))
  expect(heatmap.getAllByRole('columnheader').map((item) => item.textContent)).toEqual(['Region', 'Rice', 'Maize', 'Peanut'])
  expect(heatmap.getByRole('cell', { name: '0% (3)' }).firstElementChild).not.toHaveAttribute('data-hot')
  expect(heatmap.getByRole('cell', { name: '0% (3)' }).firstElementChild).toHaveAttribute('data-heat', '0')
  expect(heatmap.getByRole('cell', { name: '66.7% (3)' }).firstElementChild).toHaveAttribute('data-hot')
  expect(heatmap.getByRole('cell', { name: '66.7% (3)' }).firstElementChild).toHaveAttribute('data-heat', '3')
  expect(heatmap.getAllByRole('cell', { name: '—' })).toHaveLength(2)
})

it('keeps the heatmap empty state distinct from recorded zero prevalence', () => {
  const sections = fixture.sections
  render(<LocaleProvider><MycotoxinAnalysis {...sections} toxins={{ distribution: [
    ...sections.toxins.distribution,
    { toxin_code: 'DON', label: 'Deoxynivalenol', tested_count: 10, positive_count: 1, positive_pct: 10 },
    { toxin_code: 'OTA', label: 'Ochratoxin A', tested_count: 10, positive_count: 3, positive_pct: 30 },
    { toxin_code: 'ZEA', label: 'Zearalenone', tested_count: 10, positive_count: 8, positive_pct: 80 },
  ] }} heatmap={{ regions: [], commodities: [], cells: [] }} /></LocaleProvider>)
  expect(screen.getByText('No data in this section.')).toBeVisible()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
})
