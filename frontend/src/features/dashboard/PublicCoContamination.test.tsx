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
  toxins_per_sample: { '1': 10, '2': 6, '3': 0, '4+': null },
  intersections: [{ toxins: ['AFB1', 'FB1'], sample_count: 6, pct: 14.3 }, { toxins: ['AFB1', 'ZEN'], sample_count: 5, pct: null }],
  network: { nodes: [], links: [] },
}

it('shows summary, toxin-count buckets and combinations; null buckets are withheld, zero stays 0', () => {
  render(th('en', <PublicCoContamination data={full} />))
  expect(screen.getByText('Average toxins per sample').nextElementSibling).toHaveTextContent('1.4')
  expect(screen.getByText('Three or more toxins').nextElementSibling).toHaveTextContent('0%')
  expect(screen.getByText('Most common pair').nextElementSibling).toHaveTextContent('AFB1 + FB1')
  expect(screen.getByText('3 toxins').nextElementSibling).toHaveTextContent('0')
  expect(screen.getByText('4 or more toxins').nextElementSibling).toHaveTextContent('Withheld')
  expect(screen.getByRole('row', { name: /AFB1 \+ FB1/ })).toHaveTextContent('14.3%')
  expect(screen.getByRole('row', { name: /AFB1 \+ ZEN/ })).toHaveTextContent('Withheld')
})

it('says there is no data when everything is empty', () => {
  render(th('th', <PublicCoContamination data={{ ...full, summary: null, toxins_per_sample: [], intersections: [] }} />))
  expect(screen.getByText('ไม่มีข้อมูลที่เผยแพร่ในส่วนนี้')).toBeVisible()
})

it('withholds summary figures but still shows combinations when the summary is null', () => {
  render(th('en', <PublicCoContamination data={{ ...full, summary: null, toxins_per_sample: [] }} />))
  expect(screen.getByText('Most common pair').nextElementSibling).toHaveTextContent('Withheld')
  expect(screen.queryByText('Samples by number of toxins')).toBeNull()
  expect(screen.getByRole('table', { name: 'Detected combinations' })).toBeVisible()
})

it('omits the combinations table when none are published', () => {
  render(th('en', <PublicCoContamination data={{ ...full, intersections: [] }} />))
  expect(screen.queryByRole('table')).toBeNull()
  expect(screen.getByText('Samples by number of toxins')).toBeVisible()
})
