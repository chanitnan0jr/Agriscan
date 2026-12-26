import type { ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
function th(locale: Locale, node: ReactNode) {
  return <LocaleContext value={{ locale, setLocale: () => undefined }}>{node}</LocaleContext>
}
import { PublicHeatmap } from './PublicHeatmap'

const heatmap = {
  regions: ['Central', 'North'],
  commodities: ['Maize', 'Chili', 'Rice', 'Corn', 'Oat'],
  cells: [
    { region: 'Central', commodity: 'Maize', sample_count: 20, positive_count: 12, positive_pct: 60 },
    { region: 'Central', commodity: 'Chili', sample_count: 20, positive_count: 0, positive_pct: 0 },
    { region: 'Central', commodity: 'Rice', sample_count: 20, positive_count: 2, positive_pct: 10 },
    { region: 'Central', commodity: 'Corn', sample_count: 20, positive_count: 5, positive_pct: 25.5 },
    { region: 'Central', commodity: 'Oat', sample_count: 20, positive_count: 10, positive_pct: 50 },
    { region: 'North', commodity: 'Maize', sample_count: 1, positive_count: 1, positive_pct: 100 },
  ],
}

it('colours each cell by bucket boundary, says how many samples it has, and marks cells without samples as a labelled dash without a bucket', () => {
  render(th('en', <PublicHeatmap heatmap={heatmap} />))
  expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toEqual(['Region', 'Maize', 'Chili', 'Rice', 'Corn', 'Oat'])
  const central = screen.getByRole('row', { name: /Central/ })
  const levels = Array.from(central.querySelectorAll('td'), (cell) => [cell.textContent, cell.getAttribute('data-level')])
  expect(levels).toEqual([['60% n=20', '4'], ['0% n=20', '0'], ['10% n=20', '1'], ['25.5% n=20', '3'], ['50% n=20', '3']])
  const north = screen.getByRole('row', { name: /North/ })
  const cells = Array.from(north.querySelectorAll('td'))
  expect(cells.map((cell) => [cell.textContent, cell.getAttribute('data-level')])).toEqual([
    ['100% n=1', '4'],
    ['—No data', null],
    ['—No data', null],
    ['—No data', null],
    ['—No data', null],
  ])
})

it('uses the 25 percent boundary for bucket 2 and labels missing cells in Thai', () => {
  render(th('th', <PublicHeatmap heatmap={{ ...heatmap, cells: [{ region: 'Central', commodity: 'Maize', sample_count: 1200, positive_count: 300, positive_pct: 25 }] }} />))
  expect(screen.getByRole('cell', { name: /^25%\s*n=1,200$/ })).toHaveAttribute('data-level', '2')
  expect(screen.getByRole('columnheader', { name: 'ภูมิภาค' })).toBeVisible()
  expect(screen.getAllByText('ไม่มีข้อมูล')).toHaveLength(9)
})
