import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { DashboardAnalytics } from './DashboardAnalytics'
import fixture from './__fixtures__/response.json'

it('renders server counts, sparse heatmap cells, and expandible co-occurrence summaries', async () => {
  const user = userEvent.setup()
  const sections = fixture.sections
  const co = sections.co_contamination
  render(<LocaleProvider><DashboardAnalytics sections={{
    ...sections, co_contamination: {
      ...co, network: {
        ...co.network,
        links: [...co.network.links, { source: 'ZEA', target: 'OTA', value: 1 }],
      },
    },
  }} /></LocaleProvider>)

  expect(within(screen.getByRole('region', { name: 'Commodity breakdown' })).getByRole('row', { name: 'Rice 3 1 33.3%' })).toBeVisible()
  expect(within(screen.getByRole('region', { name: 'Mycotoxin detections' })).getByRole('row', { name: 'Aflatoxin B1 (AFB1) 2 1 50%' })).toBeVisible()
  const heat = within(screen.getByRole('region', { name: 'Regional heatmap' }))
  expect(heat.getAllByRole('columnheader').map((column) => column.textContent)).toEqual(['Region', 'Rice', 'Maize'])
  const central = within(heat.getByRole('row', { name: 'Central 33.3% (3) —' }))
  expect(central.getByText('—')).toBeVisible()
  expect(central.getByRole('cell', { name: '33.3% (3)' })).toHaveStyle('--dash-rate: 33.3%')
  for (const [label, value] of [
    ['Average toxins per positive sample', '1.5'],
    ['Two or more toxins', '50%'],
    ['Three or more toxins', '0%'],
    ['Most common pair', 'AFB1 + DON'],
  ] as const) {
    expect(screen.getByText(label).nextElementSibling?.textContent).toBe(value)
  }
  const buckets = screen.getByText('Toxins per positive sample').nextElementSibling
  expect(Array.from(buckets?.children ?? []).map((row) => [
    row.querySelector('dt')?.textContent, row.querySelector('dd')?.textContent,
  ])).toEqual([['1', '1'], ['2', '1'], ['3', '0'], ['4+', '0']])
  expect(screen.queryByText('Aflatoxin B1 + Deoxynivalenol')).not.toBeInTheDocument()
  await user.click(screen.getByText('Co-occurring pairs'))
  expect(await screen.findByText('Aflatoxin B1 + Deoxynivalenol')).toBeVisible()
  expect(screen.getByText('ZEA + OTA')).toBeVisible()
  await user.click(screen.getByText('Co-occurring pairs'))
  await waitFor(() => expect(screen.queryByText('ZEA + OTA')).not.toBeInTheDocument())
  await user.click(screen.getByText('Detected combinations'))
  expect(await screen.findByText('1 · 50%')).toBeVisible()
})

it('renders meaningful placeholders for empty sections of a nonempty aggregate dataset', async () => {
  const sections = fixture.sections
  render(<LocaleProvider><DashboardAnalytics sections={{
    ...sections,
    commodities: { distribution: [] },
    toxins: { distribution: [] },
    heatmap: { regions: [], commodities: [], cells: [] },
    co_contamination: {
      ...sections.co_contamination,
      summary: { avg_toxins_per_sample: 0, pct_two_plus: 0, pct_three_plus: 0, most_common_pair: 'None' },
      intersections: [], network: { links: [], nodes: [] },
    },
  }} /></LocaleProvider>)
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.getByText('Most common pair').nextElementSibling).toHaveTextContent('None')
  await userEvent.click(screen.getByText('Detected combinations'))
  await userEvent.click(screen.getByText('Co-occurring pairs'))
  await waitFor(() => expect(screen.getAllByText('No data in this section.')).toHaveLength(5))
  const messages = screen.getAllByText('No data in this section.')
  for (const message of messages) expect(message).toBeVisible()
})
