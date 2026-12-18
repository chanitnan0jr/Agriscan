import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { expect, it } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import fixture from './__fixtures__/response.json'
import RegionalRiskRanking from './RegionalRiskRanking'

it('ranks by the active map measure and applies or clears a linked province', async () => {
  const regional = fixture.sections.regional
  render(<MemoryRouter><LocaleProvider>
    <RegionalRiskRanking regional={regional} province="Bangkok" query="province=Bangkok&sub_type=Rice" byCount />
  </LocaleProvider></MemoryRouter>)
  const ranking = within(screen.getByRole('region', { name: 'Province ranking' }))
  const selected = ranking.getAllByRole('link')[0]
  expect(selected).toHaveAttribute('aria-current', 'true')
  expect(selected).toHaveAttribute('href', '/?sub_type=Rice')
  expect(selected).toHaveTextContent('Bangkok')
  expect(selected).toHaveTextContent(/· [\d,]+ samples/)
  expect(selected).not.toHaveTextContent('Samples')
  expect(selected).toHaveTextContent('Dominant toxinAFB1')
  expect(ranking.getByRole('link', { name: /Chiang Mai/ })).toHaveAttribute('href', '/?province=Chiang+Mai&sub_type=Rice')
  await userEvent.click(ranking.getByText('Regional totals'))
  expect(ranking.getByText('3 · 33.3%')).toBeVisible()
})

it('handles no ranked provinces and a province without a dominant toxin', () => {
  const province = fixture.sections.regional.provinces[0]
  if (!province) throw new Error('fixture needs a province')
  const tree = (provinces: typeof fixture.sections.regional.provinces) => <MemoryRouter><LocaleProvider>
    <RegionalRiskRanking regional={{ provinces, regions: [] }} province="" query="" byCount={false} />
  </LocaleProvider></MemoryRouter>
  const view = render(tree([]))
  expect(screen.getByText('No data in this section.')).toBeVisible()
  view.rerender(tree([{ ...province, province: 'Other', dominant_toxin: '' }]))
  expect(screen.getByText('—')).toBeVisible()
})
