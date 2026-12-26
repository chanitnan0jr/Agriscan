import type { ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
function th(locale: Locale, node: ReactNode) {
  return <LocaleContext value={{ locale, setLocale: () => undefined }}>{node}</LocaleContext>
}
import { PublicCoContamination } from './PublicCoContamination'
import type { PublicSnapshot } from './snapshotApi'

type Data = PublicSnapshot['sections']['co_contamination']
const full: Data = {
  summary: { avg_toxins_per_sample: 1.4, pct_two_plus: 25, pct_three_plus: 0, most_common_pair: 'AFB1 + FB1' },
  toxins_per_sample: { '1': 10, '2': 6, '3': 0, '4+': 2 },
  intersections: [{ toxins: ['AFB1', 'FB1'], sample_count: 6, pct: 14.3 }, { toxins: ['AFB1', 'ZEN'], sample_count: 5, pct: 12.5 }],
  network: { nodes: [], links: [] },
}

it('shows summary, toxin-count buckets and combinations, with zero kept as 0', () => {
  render(th('en', <PublicCoContamination data={full} />))
  expect(screen.getByText('Average toxins per sample').nextElementSibling).toHaveTextContent('1.4')
  expect(screen.getByText('Two or more toxins').nextElementSibling).toHaveTextContent('25%')
  expect(screen.getByText('Three or more toxins').nextElementSibling).toHaveTextContent('0%')
  expect(screen.getByText('Most common pair').nextElementSibling).toHaveTextContent('AFB1 + FB1')
  expect(screen.getByText('1 toxin').nextElementSibling).toHaveTextContent('10')
  expect(screen.getByText('2 toxins').nextElementSibling).toHaveTextContent('6')
  expect(screen.getByText('3 toxins').nextElementSibling).toHaveTextContent('0')
  expect(screen.getByText('4 or more toxins').nextElementSibling).toHaveTextContent('2')
  expect(screen.getByRole('row', { name: /AFB1 \+ FB1/ })).toHaveTextContent('14.3%')
  expect(screen.getByRole('row', { name: /AFB1 \+ ZEN/ })).toHaveTextContent('12.5%')
})

it('shows zeros when no sample was positive', () => {
  const negative: Data = {
    ...full,
    summary: { avg_toxins_per_sample: 0, pct_two_plus: 0, pct_three_plus: 0, most_common_pair: 'None' },
    toxins_per_sample: { '1': 0, '2': 0, '3': 0, '4+': 0 },
    intersections: [],
  }
  render(th('th', <PublicCoContamination data={negative} />))
  expect(screen.getByText('จำนวนสารพิษเฉลี่ยต่อตัวอย่าง').nextElementSibling).toHaveTextContent('0')
  expect(screen.getByText('คู่ที่พบบ่อยที่สุด').nextElementSibling).toHaveTextContent('ไม่พบสาร')
  expect(screen.queryByText('ไม่มีข้อมูลที่เผยแพร่ในส่วนนี้')).toBeNull()
})

it('shows the localized label for the API None common pair and omits an empty combinations table', () => {
  const singleToxins: Data = {
    ...full,
    summary: { ...full.summary, most_common_pair: 'None' },
    intersections: [],
  }
  const view = render(th('en', <PublicCoContamination data={singleToxins} />))
  expect(screen.getByText('Most common pair').nextElementSibling).toHaveTextContent('None detected')
  expect(screen.queryByText('None')).toBeNull()
  expect(screen.queryByRole('table')).toBeNull()
  expect(screen.getByText('Samples by number of toxins')).toBeVisible()

  view.rerender(th('th', <PublicCoContamination data={singleToxins} />))
  expect(screen.getByText('คู่ที่พบบ่อยที่สุด').nextElementSibling).toHaveTextContent('ไม่พบสาร')
  expect(screen.queryByRole('table')).toBeNull()
})
