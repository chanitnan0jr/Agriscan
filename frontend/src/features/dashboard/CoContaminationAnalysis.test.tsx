import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { useLocale } from '../../shared/i18n/locale'
import fixture from './__fixtures__/response.json'
import CoContaminationAnalysis from './CoContaminationAnalysis'

function LocaleSwitcher() {
  const { locale, setLocale } = useLocale()
  return <button type="button" onClick={() => setLocale(locale === 'en' ? 'th' : 'en')}>switch</button>
}

it('shows server combination percentages and collapses the distribution with the network', async () => {
  const { container } = render(<LocaleProvider><CoContaminationAnalysis data={fixture.sections.co_contamination} /></LocaleProvider>)
  expect(screen.getByText('Average toxins per positive sample').nextElementSibling).toHaveTextContent('1.5')
  expect(screen.getByText('Two or more toxins').nextElementSibling).toHaveTextContent('50%')
  expect(screen.getByText('Three or more toxins').nextElementSibling).toHaveTextContent('0%')

  const table = within(screen.getByRole('table', { name: 'Detected combinations' }))
  const row = within(table.getByRole('row', { name: 'AFB1 + DON 1 50%' }))
  expect(row.getByRole('rowheader')).toHaveTextContent('AFB1 + DON')
  expect(row.getByRole('cell', { name: '50%' })).toBeVisible()
  expect(container.querySelector('svg[aria-label="Co-occurrence network"]')).toBeInTheDocument()
  expect(screen.getByText('Most common pair · AFB1 + DON')).toBeVisible()

  // The network pair opens a two-column layout on large screens.
  const grid = screen.getByText('Co-occurrence network').closest('div')
  expect(grid?.className).toBe('grid min-w-0 gap-5 lg:grid-cols-2')

  // The chevron rotates when collapsed and restores when reopened.
  const toggle = screen.getByRole('button', { name: 'Co-contamination' })
  expect(toggle.querySelector('svg')?.getAttribute('class')).toContain('size-4 shrink-0')
  expect(toggle.querySelector('svg')?.getAttribute('class')).not.toContain('rotate-180')
  await userEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(toggle.querySelector('svg')?.getAttribute('class')).toContain('rotate-180')
  expect(screen.queryByRole('img', { name: 'Co-occurrence network' })).not.toBeInTheDocument()
  await userEvent.click(toggle)
  expect(screen.getByRole('img', { name: 'Co-occurrence network' })).toBeVisible()
})

it('localizes an empty most-common pair in Thai', async () => {
  const data = fixture.sections.co_contamination
  render(<LocaleProvider>
    <LocaleSwitcher />
    <CoContaminationAnalysis data={{ ...data, summary: { ...data.summary, most_common_pair: 'None' }, intersections: [] }} />
  </LocaleProvider>)
  expect(screen.getByText('Most common pair · None')).toBeVisible()
  expect(screen.queryByRole('table', { name: 'Detected combinations' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'switch' }))
  expect(screen.getByText('คู่ที่พบร่วมบ่อยที่สุด · ไม่มี')).toBeVisible()
})

it('shows the network empty state without a second chart column when no pairs co-occur', () => {
  const data = fixture.sections.co_contamination
  render(<LocaleProvider><CoContaminationAnalysis data={{ ...data, network: { nodes: [], links: [] } }} /></LocaleProvider>)
  expect(screen.getByText('No data in this section.')).toBeVisible()
  expect(screen.getByRole('region', { name: 'Toxins per positive sample' })).toBeVisible()
  const grid = screen.getByText('Co-occurrence network').closest('div')
  expect(grid?.className).toBe('grid min-w-0 gap-5')
})

it('caps the intersection table at ten combinations', () => {
  const data = fixture.sections.co_contamination
  const intersections = Array.from({ length: 12 }, (_, index) => ({
    toxins: ['AFB1', 'T' + index], sample_count: 1, pct: 5,
  }))
  render(<LocaleProvider><CoContaminationAnalysis data={{ ...data, intersections }} /></LocaleProvider>)
  const table = screen.getByRole('table', { name: 'Detected combinations' })
  expect(within(table).getAllByRole('row')).toHaveLength(11)
  expect(within(table).getAllByRole('rowheader')).toHaveLength(10)
})
