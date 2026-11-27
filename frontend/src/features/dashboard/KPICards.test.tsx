import { render, screen, within } from '@testing-library/react'
import { Database } from 'lucide-react'
import { expect, it } from 'vitest'
import KPICards from './KPICards'

it('renders six cards with the legacy grid separators, accent, and metric context', () => {
  const cards = Array.from({ length: 6 }, (_, index) => ({
    label: 'Metric ' + index, value: String(index), context: 'Summary ' + index, icon: Database,
  }))
  const flagged = { label: 'Detections', value: '8', context: 'Tested', icon: Database, accent: 'red' as const }
  render(<KPICards label="KPIs" cards={[...cards.slice(0, 5), flagged]} />)
  const kpis = within(screen.getByRole('region', { name: 'KPIs' }))
  expect(kpis.getByText('Summary 0').parentElement?.parentElement).toHaveClass('md:border-r', 'lg:border-r', 'lg:border-b')
  expect(kpis.getByText('Summary 2').parentElement?.parentElement).toHaveClass('lg:border-r-0')
  expect(kpis.getByText('Summary 3').parentElement?.parentElement).toHaveClass('lg:border-b-0')
  expect(kpis.getByText('8')).toHaveClass('text-red-700')
  expect(kpis.getByText('0')).toHaveClass('text-gfs-maroon')
})
