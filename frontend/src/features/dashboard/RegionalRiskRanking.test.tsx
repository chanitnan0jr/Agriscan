import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { expect, it } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { useLocale } from '../../shared/i18n/locale'
import type { DashboardSections } from './dashboardApi'
import fixture from './__fixtures__/response.json'
import RegionalRiskRanking from './RegionalRiskRanking'

const base = fixture.sections.regional.provinces[0]
if (!base) throw new Error('fixture needs a province')
const row = (province: string, positive_count: number, positive_pct: number, dominant_toxin: string | null = 'AFB1') =>
  ({ ...base, province, positive_count, positive_pct, dominant_toxin })
const tree = (provinces: DashboardSections['regional']['provinces'], byCount = false, province: string[] = []) =>
  <MemoryRouter><LocaleProvider>
    <RegionalRiskRanking regional={{ provinces, regions: [] }} province={province} query="" byCount={byCount} />
  </LocaleProvider></MemoryRouter>

it('ranks by the active map measure and applies or clears a linked province', async () => {
  const regional = fixture.sections.regional
  render(<MemoryRouter><LocaleProvider>
    <RegionalRiskRanking regional={regional} province={['Bangkok']} query="province=Bangkok&sub_type=Rice" byCount />
  </LocaleProvider></MemoryRouter>)
  const ranking = within(screen.getByRole('region', { name: 'Regional Risk Ranking' }))
  expect(ranking.getByText('Sorted by Positive Sample Count')).toBeVisible()
  const selected = ranking.getAllByRole('link')[0]
  expect(selected).toHaveAttribute('aria-current', 'true')
  expect(selected).toHaveAttribute('href', '/?sub_type=Rice')
  expect(selected).toHaveTextContent('Bangkok')
  expect(selected).toHaveTextContent('Dominant toxinAFB1')
  expect(ranking.getByRole('link', { name: /Chiang Mai/ })).toHaveAttribute('href', '/?province=Bangkok&province=Chiang+Mai&sub_type=Rice')
  await userEvent.click(ranking.getByText('Regional totals'))
  expect(ranking.getByText('3 · 33.3%')).toBeVisible()
})

it('explains the measures and sorts by detection rate by default', () => {
  render(tree([row('Low One', 1, 10), row('Top One', 9, 90)]))
  const ranking = within(screen.getByRole('region', { name: 'Regional Risk Ranking' }))
  expect(ranking.getByRole('heading', { level: 2, name: 'Regional Risk Ranking' })).toBeVisible()
  expect(ranking.getByText('Sorted by % Detection Rate')).toBeVisible()
  expect(ranking.getByText('Detection rate:').parentElement).toHaveTextContent('Detection rate: (Positive / Total) × 100')
  expect(ranking.getByText('Pos. samples:').parentElement).toHaveTextContent('Pos. samples: detected volume')
  expect(ranking.getAllByRole('link').map((link) => link.textContent?.slice(0, 1))).toEqual(['1', '2'])
  expect(ranking.getAllByRole('link')[0]).toHaveTextContent('Top One')
})

it('shows a numbered circle, risk pill, labelled stats and dominant toxin per row', () => {
  render(tree([row('Alpha', 8, 77.8, 'DON'), row('Beta', 4, 50), row('Gamma', 3, 25), row('Delta', 0, 24.9)]))
  const links = screen.getAllByRole('link')
  const pills = links.map((link) => within(link).getByText(/^(Low|Medium|High|Critical)$/))
  expect(pills.map((pill) => [pill.textContent, pill.getAttribute('data-level')])).toEqual([
    ['Critical', 'critical'], ['High', 'high'], ['Medium', 'medium'], ['Low', 'low'],
  ])
  const first = within(links[0] as HTMLElement)
  expect(first.getByText('1')).toHaveClass('dash-rank-n')
  expect(first.getByText('Detection rate').nextElementSibling).toHaveTextContent('77.8%')
  expect(first.getByText('Pos. samples').nextElementSibling).toHaveTextContent('8')
  expect(first.getByText('Dominant toxin').nextElementSibling).toHaveTextContent('DON')
})

it('translates the level pills and labels', () => {
  function Thai() {
    const { setLocale } = useLocale()
    return <button type="button" onClick={() => setLocale('th')}>th</button>
  }
  render(<LocaleProvider><MemoryRouter>
    <Thai />
    <RegionalRiskRanking regional={{ provinces: [row('Alpha', 8, 80)], regions: [] }} province={[]} query="" byCount={false} />
  </MemoryRouter></LocaleProvider>)
  return userEvent.click(screen.getByRole('button', { name: 'th' })).then(() => {
    expect(screen.getByRole('region', { name: 'อันดับความเสี่ยงรายภูมิภาค' })).toBeVisible()
    expect(screen.getByText('วิกฤต')).toHaveAttribute('data-level', 'critical')
    expect(screen.getByText('ตัวอย่างที่พบ')).toBeVisible()
  })
})

it('handles no ranked provinces and a province without a dominant toxin', () => {
  const view = render(tree([]))
  expect(screen.getByText('No data in this section.')).toBeVisible()
  view.rerender(tree([row('Other', 1, 10, '')]))
  expect(screen.getByText('None detected')).toBeVisible()
})

it.each([['', 'empty'], [null, 'null'], ['None', 'None'], ['none', 'none'], ['  NONE ', 'padded']])(
  'shows None detected instead of the raw %j dominant toxin (%s)', (toxin: string | null, _kind: string) => {
    render(tree([row('Other', 0, 0, toxin)]))
    expect(screen.getByText('Dominant toxin').nextElementSibling).toHaveTextContent('None detected')
  })

it('keeps a real dominant toxin whose name merely contains none', () => {
  render(tree([row('Other', 1, 10, 'Nonexistin')]))
  expect(screen.getByText('Dominant toxin').nextElementSibling).toHaveTextContent('Nonexistin')
})

it('marks several selected provinces and gives 0% the grey none pill', () => {
  render(tree([row('Alpha', 0, 0), row('Beta', 1, 0.1), row('Gamma', 1, 5)], false, ['Alpha', 'Gamma']))
  expect(screen.getByRole('link', { name: /Alpha/ })).toHaveAttribute('aria-current', 'true')
  expect(screen.getByRole('link', { name: /Gamma/ })).toHaveAttribute('aria-current', 'true')
  expect(screen.getByRole('link', { name: /Beta/ })).not.toHaveAttribute('aria-current')
  expect(screen.getByText('None', { selector: '.db-level' })).toHaveAttribute('data-level', 'none')
  expect(screen.getAllByText('Low', { selector: '.db-level' })).toHaveLength(2)
})

it('marks rows under 5 samples with a faded pill and an n<5 hint without changing the order', () => {
  const sized = (province: string, sample_count: number, pct: number) => ({ ...row(province, 1, pct), sample_count })
  render(tree([sized('Alpha', 4, 60), sized('Beta', 5, 50), sized('Gamma', 3, 40)]))
  const links = screen.getAllByRole('link')
  expect(links.map((link) => link.textContent?.includes('n<5'))).toEqual([true, false, true])
  expect(links.map((link) => within(link).getByText(/^(High|Medium)$/).hasAttribute('data-small'))).toEqual([true, false, true])
  expect(links.map((link) => link.querySelector('strong')?.textContent)).toEqual(['Alpha', 'Beta', 'Gamma'])
  expect(within(links[0] as HTMLElement).getByText('n<5')).toHaveClass('dash-rank-hint')
})
