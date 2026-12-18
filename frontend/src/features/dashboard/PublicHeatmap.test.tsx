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
    { region: 'Central', commodity: 'Maize', sample_count: 20, positive_pct: 60 },
    { region: 'Central', commodity: 'Chili', sample_count: 20, positive_pct: 0 },
    { region: 'Central', commodity: 'Rice', sample_count: 20, positive_pct: 10 },
    { region: 'Central', commodity: 'Corn', sample_count: 20, positive_pct: 25.5 },
    { region: 'Central', commodity: 'Oat', sample_count: 20, positive_pct: 50 },
    { region: 'North', commodity: 'Maize', sample_count: 6, positive_pct: null },
  ],
}

it('colours each cell by bucket boundary and marks withheld or omitted cells as a dash without a bucket', () => {
  render(th('en', <PublicHeatmap heatmap={heatmap} />))
  const central = screen.getByRole('row', { name: /Central/ })
  const levels = Array.from(central.querySelectorAll('td'), (cell) => [cell.textContent, cell.getAttribute('data-level')])
  expect(levels).toEqual([['60%', '4'], ['0%', '0'], ['10%', '1'], ['25.5%', '3'], ['50%', '3']])
  const north = screen.getByRole('row', { name: /North/ })
  const cells = Array.from(north.querySelectorAll('td'))
  expect(cells.every((cell) => cell.textContent === '—Withheld' && !cell.hasAttribute('data-level'))).toBe(true)
  expect(cells).toHaveLength(5)
})

it('uses the 25 percent boundary for bucket 2', () => {
  render(th('th', <PublicHeatmap heatmap={{ ...heatmap, cells: [{ region: 'Central', commodity: 'Maize', sample_count: 9, positive_pct: 25 }] }} />))
  expect(screen.getByRole('cell', { name: '25%' })).toHaveAttribute('data-level', '2')
  expect(screen.getByRole('columnheader', { name: 'ภูมิภาค' })).toBeVisible()
})
