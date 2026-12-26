import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { expect, it } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import type { DashboardSections } from './dashboardApi'
import fixture from './__fixtures__/response.json'
import RegionalRiskRanking from './RegionalRiskRanking'

const base = fixture.sections.regional.provinces[0]
if (!base) throw new Error('fixture needs a province')
type Regions = DashboardSections['regional']['regions']
const row = (province: string, positive_count: number, positive_pct: number, dominant_toxin: string | null = 'AFB1', sample_count = 20) =>
  ({ ...base, province, positive_count, positive_pct, dominant_toxin, sample_count })
const sized = (province: string, sample_count: number, positive_pct: number) =>
  row(province, Math.round(sample_count * positive_pct / 100), positive_pct, 'AFB1', sample_count)
const regionRow = (region: string, sample_count: number, positive_pct: number): Regions[number] =>
  ({ region, sample_count, positive_pct, positive_count: Math.round(sample_count * positive_pct / 100) })
const tree = (provinces: DashboardSections['regional']['provinces'], byCount = false, province: string[] = [], regions: Regions = []) =>
  <MemoryRouter><LocaleProvider>
    <RegionalRiskRanking regional={{ provinces, regions }} province={province} query="" byCount={byCount} />
  </LocaleProvider></MemoryRouter>

const rankingLinks = () => within(screen.getByRole('region', { name: /Regional Risk Ranking|อันดับความเสี่ยงรายภูมิภาค/ })).getAllByRole('link')
const provinceNames = (links: HTMLElement[]) => links.map((link) => within(link).getByText((_, el) => el?.tagName === 'STRONG').textContent)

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

it('marks rows under 5 samples with a faded pill and an n<5 hint after the ranked provinces', () => {
  render(tree([sized('Alpha', 4, 60), sized('Beta', 5, 50), sized('Gamma', 3, 40)]))
  const links = screen.getAllByRole('link')
  expect(links.map((link) => link.textContent?.includes('n<5'))).toEqual([false, true, true])
  expect(links.map((link) => within(link).getByText(/^(High|Medium)$/).hasAttribute('data-small'))).toEqual([false, true, true])
  expect(provinceNames(links)).toEqual(['Beta', 'Alpha', 'Gamma'])
  const smallRow = links[1]
  if (!smallRow) throw new Error('missing small row')
  expect(within(smallRow).getByText('n<5')).toHaveClass('dash-rank-hint')
})

it('groups the risk pill and n<5 hint separately from the province name', () => {
  const province = 'Phra Nakhon Si Ayutthaya'
  render(tree([sized(province, 3, 100)]))
  const row = within(screen.getByRole('link', { name: /Phra Nakhon Si Ayutthaya/ }))
  const badge = row.getByText('Critical')
  const hint = row.getByText('n<5')
  expect(badge.parentElement).toBe(hint.parentElement)
  expect(badge.parentElement).not.toContainElement(row.getByText(province))
})

it('ranks provinces of 5+ samples by rate, then small provinces by rate with a dash hidden from screen readers, and one note', () => {
  const input = Object.freeze([
    Object.freeze(sized('TinyHigh', 1, 100)),
    Object.freeze(sized('SmallTieB', 4, 75)),
    Object.freeze(sized('BigLow', 5, 40)),
    Object.freeze(sized('SmallTieA', 2, 75)),
    Object.freeze(sized('BigTop', 60, 66.7)),
    Object.freeze(sized('AlphaTie', 10, 40)),
  ])
  render(tree([...input]))
  const links = screen.getAllByRole('link')
  expect(provinceNames(links)).toEqual(['BigTop', 'AlphaTie', 'BigLow', 'TinyHigh', 'SmallTieA', 'SmallTieB'])
  expect(input.map((entry) => entry.province)).toEqual(['TinyHigh', 'SmallTieB', 'BigLow', 'SmallTieA', 'BigTop', 'AlphaTie'])

  links.forEach((link, index) => {
    const badge = within(link).getByText(index < 3 ? String(index + 1) : '—')
    expect(badge).toHaveClass('dash-rank-n')
    if (index < 3) {
      expect(badge).not.toHaveAttribute('aria-hidden')
      expect(within(link).queryByText('n<5')).not.toBeInTheDocument()
    } else {
      expect(badge).toHaveAttribute('aria-hidden', 'true')
      expect(within(link).getByText('n<5')).toHaveClass('dash-rank-hint')
    }
  })
  expect(links[3]).toHaveAttribute('href', '/?province=TinyHigh')
  expect(links[3]).not.toHaveAccessibleName(expect.stringContaining('—'))
  expect(screen.getAllByText(dashboardCopy.en.smallGroupNote)).toHaveLength(1)
})

it('sorts by positive count and numbers every row when byCount is true, even for small groups', () => {
  render(tree([sized('Large', 50, 4), sized('Tiny', 3, 100), row('Zed', 2, 20, 'AFB1', 10), row('Able', 2, 20, 'AFB1', 10)], true))
  const links = screen.getAllByRole('link')
  expect(provinceNames(links)).toEqual(['Tiny', 'Able', 'Large', 'Zed'])
  links.forEach((link, index) => {
    const badge = within(link).getByText(String(index + 1), { selector: '.dash-rank-n' })
    expect(badge).toHaveClass('dash-rank-n')
    expect(badge).not.toHaveAttribute('aria-hidden')
  })
  const [tiny, able] = links
  if (!tiny || !able) throw new Error('missing count-sorted rows')
  expect(within(tiny).getByText('n<5')).toBeVisible()
  expect(within(able).queryByText('n<5')).not.toBeInTheDocument()
  expect(screen.getAllByText(dashboardCopy.en.smallGroupNote)).toHaveLength(1)
})

it('marks small regions in regional totals with n<5 and shows one note when only a region is small', async () => {
  const provinces = [sized('P1', 10, 30), sized('P2', 20, 40)]
  const regions = [regionRow('BigR', 8, 25), regionRow('SmallR', 4, 50), regionRow('TinyR', 1, 100)]
  render(tree(provinces, false, [], regions))
  expect(screen.getAllByText(dashboardCopy.en.smallGroupNote)).toHaveLength(1)
  expect(screen.getAllByRole('link')).toHaveLength(2)
  expect(rankingLinks().map((link) => within(link).queryByText('n<5'))).toEqual([null, null])

  const user = userEvent.setup()
  await user.click(screen.getByText('Regional totals'))
  const totals = screen.getByText('Regional totals').closest('details')
  if (!totals) throw new Error('totals details missing')
  const scope = within(totals)
  expect(scope.getAllByText('n<5')).toHaveLength(2)
  const smallDt = scope.getByText('SmallR')
  const tinyDt = scope.getByText('TinyR')
  const bigDt = scope.getByText('BigR')
  expect(smallDt.tagName).toBe('DT')
  expect(tinyDt.tagName).toBe('DT')
  expect(bigDt.tagName).toBe('DT')
  expect(smallDt).toHaveTextContent('SmallR')
  expect(smallDt).toHaveTextContent('n<5')
  expect(tinyDt).toHaveTextContent('n<5')
  expect(bigDt).not.toHaveTextContent('n<5')
  expect(scope.getByText('4 · 50%')).toBeVisible()
  expect(scope.getByText('1 · 100%')).toBeVisible()
  expect(scope.getByText('8 · 25%')).toBeVisible()
})

it('marks a small region in Thai and shows the Thai note once, and shows no note when nothing is small or lists are empty', async () => {
  function Thai() {
    const { setLocale } = useLocale()
    return <button type="button" onClick={() => setLocale('th')}>th-note</button>
  }
  const largeRegions = [regionRow('R1', 10, 10), regionRow('R2', 20, 20)]
  const view = render(<LocaleProvider><MemoryRouter>
    <Thai />
    <RegionalRiskRanking regional={{ provinces: [sized('P1', 8, 20), sized('P2', 12, 30)], regions: largeRegions }} province={[]} query="" byCount={false} />
  </MemoryRouter></LocaleProvider>)
  expect(screen.queryByText(dashboardCopy.en.smallGroupNote)).not.toBeInTheDocument()
  expect(screen.queryByText('n<5')).not.toBeInTheDocument()
  expect(screen.queryByText(dashboardCopy.en.unavailableSection)).not.toBeInTheDocument()

  view.rerender(<LocaleProvider><MemoryRouter>
    <Thai />
    <RegionalRiskRanking regional={{ provinces: [], regions: [] }} province={[]} query="" byCount={false} />
  </MemoryRouter></LocaleProvider>)
  expect(screen.getByText(dashboardCopy.en.unavailableSection)).toBeVisible()
  expect(screen.queryByText(dashboardCopy.en.smallGroupNote)).not.toBeInTheDocument()

  view.rerender(<LocaleProvider><MemoryRouter>
    <Thai />
    <RegionalRiskRanking regional={{ provinces: [], regions: [regionRow('TinyThai', 2, 50), regionRow('BigThai', 6, 25)] }} province={[]} query="" byCount={false} />
  </MemoryRouter></LocaleProvider>)
  await userEvent.click(screen.getByRole('button', { name: 'th-note' }))
  expect(screen.getAllByText(dashboardCopy.th.smallGroupNote)).toHaveLength(1)
  expect(screen.getAllByText('n<5')).toHaveLength(1)
  const tinyDt = screen.getByText('TinyThai')
  const bigDt = screen.getByText('BigThai')
  expect(tinyDt).toHaveTextContent('TinyThai')
  expect(tinyDt).toHaveTextContent('n<5')
  expect(bigDt).not.toHaveTextContent('n<5')
})
