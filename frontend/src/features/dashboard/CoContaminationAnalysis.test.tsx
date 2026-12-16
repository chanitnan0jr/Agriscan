import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import fixture from './__fixtures__/response.json'
import CoContaminationAnalysis from './CoContaminationAnalysis'

it('shows server combination percentages and collapses the distribution with the network', async () => {
  const { container } = render(<LocaleProvider><CoContaminationAnalysis data={fixture.sections.co_contamination} /></LocaleProvider>)
  expect(screen.getByText('Average toxins per positive sample').nextElementSibling).toHaveTextContent('1.5')
  const table = within(screen.getByRole('table', { name: 'Detected combinations' }))
  const row = within(table.getByRole('row', { name: 'AFB1 + DON 1 50%' }))
  expect(row.getByRole('rowheader')).toHaveTextContent('AFB1 + DON')
  expect(row.getByRole('cell', { name: '50%' })).toBeVisible()
  expect(container.querySelector('svg[aria-label="Co-occurrence network"]')).toBeInTheDocument()
  expect(screen.getByText('Most common pair · AFB1 + DON')).toBeVisible()
  const toggle = screen.getByRole('button', { name: 'Co-contamination' })
  await userEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('img', { name: 'Co-occurrence network' })).not.toBeInTheDocument()
  await userEvent.click(toggle)
  expect(screen.getByRole('img', { name: 'Co-occurrence network' })).toBeVisible()
})

it('localizes an empty most-common pair', () => {
  const data = fixture.sections.co_contamination
  render(<LocaleProvider><CoContaminationAnalysis data={{
    ...data, summary: { ...data.summary, most_common_pair: 'None' }, intersections: [],
  }} /></LocaleProvider>)
  expect(screen.getByText('Most common pair · None')).toBeVisible()
  expect(screen.queryByRole('table', { name: 'Detected combinations' })).not.toBeInTheDocument()
})

it('shows the network empty state without a second chart column when no pairs co-occur', () => {
  const data = fixture.sections.co_contamination
  render(<LocaleProvider><CoContaminationAnalysis data={{ ...data, network: { nodes: [], links: [] } }} /></LocaleProvider>)
  expect(screen.getByText('No data in this section.')).toBeVisible()
  expect(screen.getByRole('region', { name: 'Toxins per positive sample' })).toBeVisible()
})
