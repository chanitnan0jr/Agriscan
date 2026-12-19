import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import fixture from './__fixtures__/response.json'
import { DashboardGeography } from './DashboardGeography'

vi.mock('./RegionalRiskMap', () => ({ default: ({ onModeChange }: { onModeChange: (byCount: boolean) => void }) =>
  <button type="button" onClick={() => onModeChange(true)}>Positive-count layer</button>,
}))

it('shares the legacy atlas layer with the province ranking', async () => {
  render(<MemoryRouter><LocaleProvider>
    <DashboardGeography regional={fixture.sections.regional} query="" province={[]} token="token" scope="own_samples" />
  </LocaleProvider></MemoryRouter>)
  const ranking = within(screen.getByRole('region', { name: 'Regional Risk Ranking' }))
  expect(ranking.getAllByRole('link')[0]).toHaveTextContent('Chiang Mai')
  await userEvent.click(await screen.findByRole('button', { name: 'Positive-count layer' }))
  expect(ranking.getAllByRole('link')[0]).toHaveTextContent('Bangkok')
})
