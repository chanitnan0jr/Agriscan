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

const data = fixture.sections.co_contamination
const rows = [
  { toxins: ['ZEA'], sample_count: 5, pct: 8 },
  { toxins: ['AFB1'], sample_count: 3, pct: 4 },
  { toxins: ['AFB1', 'DON'], sample_count: 2, pct: 2 },
]

it('shows the three headline stats with the average to one decimal', () => {
  render(<LocaleProvider><CoContaminationAnalysis data={{ ...data, summary: { ...data.summary, avg_toxins_per_sample: 2, pct_two_plus: 77.4, pct_three_plus: 59.7 } }} /></LocaleProvider>)
  expect(screen.getByText('Avg toxins per positive sample').nextElementSibling).toHaveTextContent('2.0')
  expect(screen.getByText('Samples with 2+ toxins').nextElementSibling).toHaveTextContent('77.4%')
  expect(screen.getByText('Samples with 3+ toxins').nextElementSibling).toHaveTextContent('59.7%')
  expect(screen.getAllByRole('term').map((term) => term.parentElement?.lastElementChild?.tagName)).toEqual(['DD', 'DD', 'DD'])
})

it('lists rank cards in order with the share, combination and a bar relative to the top share', () => {
  render(<LocaleProvider><CoContaminationAnalysis data={{ ...data, intersections: rows }} /></LocaleProvider>)
  const list = within(screen.getByRole('list'))
  const cards = list.getAllByRole('listitem')
  expect(cards).toHaveLength(3)
  expect(cards.map((card) => card.querySelector('.db-tag')?.textContent)).toEqual(['Rank #1', 'Rank #2', 'Rank #3'])
  expect(cards.map((card) => card.querySelector('b')?.textContent)).toEqual(['8%', '4%', '2%'])
  expect(cards.map((card) => card.querySelector('.db-rank-combo')?.firstChild?.textContent)).toEqual(['ZEA', 'AFB1', 'AFB1 + DON'])
  expect(cards.map((card) => card.querySelector<HTMLElement>('.db-bar > i')?.style.width)).toEqual(['100%', '50%', '25%'])
  // The sample count stays available as a tooltip and to screen readers.
  expect(cards[0]).toHaveAttribute('title', '5 samples')
  expect(cards[2]).toHaveTextContent('AFB1 + DON (2 samples)')
  expect(screen.getByRole('heading', { name: 'Common Co-occurrences' })).toBeVisible()
  expect(screen.getByText(/ordered by prevalence/)).toBeVisible()
})

it('caps the rank cards at ten combinations', () => {
  const intersections = Array.from({ length: 12 }, (_, index) => ({ toxins: ['AFB1', 'T' + index], sample_count: 1, pct: 5 }))
  render(<LocaleProvider><CoContaminationAnalysis data={{ ...data, intersections }} /></LocaleProvider>)
  expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(10)
})

it('keeps every bar empty when no combination has a share', () => {
  render(<LocaleProvider><CoContaminationAnalysis data={{ ...data, intersections: [{ toxins: ['AFB1'], sample_count: 0, pct: 0 }] }} /></LocaleProvider>)
  expect(screen.getByRole('listitem').querySelector<HTMLElement>('.db-bar > i')?.style.width).toBe('0%')
})

it('shows an empty note instead of cards when there are no combinations', () => {
  render(<LocaleProvider><CoContaminationAnalysis data={{ ...data, intersections: [] }} /></LocaleProvider>)
  expect(screen.queryByRole('list')).not.toBeInTheDocument()
  expect(screen.getByText('No data in this section.')).toBeVisible()
})

it('places the network and burden panels side by side with info hints and no legacy threshold wording', () => {
  const { container } = render(<LocaleProvider><CoContaminationAnalysis data={data} /></LocaleProvider>)
  const panels = container.querySelector('.db-panels')
  expect(panels?.children).toHaveLength(2)
  expect(screen.getByRole('heading', { name: 'Network Strength Analysis' })).toBeVisible()
  expect(screen.getByRole('heading', { name: 'Burden Distribution (Toxins per Sample)' })).toBeVisible()
  expect(screen.getByRole('img', { name: 'Co-occurrence network' }).closest('.db-panel')).toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'Toxins per positive sample' }).closest('.db-panel')).toHaveClass('db-panel-pad')
  expect(screen.getByRole('button', { name: /^Chart description: Shows which toxins/ })).toBeVisible()
  expect(screen.getByRole('button', { name: /^Chart description: How many different toxins/ })).toBeVisible()
  expect(screen.queryByText(/threshold/i)).not.toBeInTheDocument()
  // Legacy had no sub-toggle: the section is a plain region.
  expect(screen.queryByRole('button', { name: 'Co-contamination' })).not.toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'Co-contamination' })).toBeVisible()
})

it('keeps the network panel at full height with a muted empty message and localizes it', async () => {
  const { container } = render(<LocaleProvider>
    <LocaleSwitcher />
    <CoContaminationAnalysis data={{ ...data, network: { nodes: [], links: [] } }} />
  </LocaleProvider>)
  const panel = container.querySelector('.db-panel')
  expect(panel).toContainElement(screen.getByText('No co-occurrence detected'))
  expect(container.querySelectorAll('.db-panels > div')).toHaveLength(2)
  expect(screen.getByRole('region', { name: 'Toxins per positive sample' })).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'switch' }))
  expect(screen.getByText('ไม่พบสารที่ตรวจพบร่วมกัน')).toBeVisible()
  expect(screen.getByText('ชุดสารที่พบร่วมกันบ่อย')).toBeVisible()
  expect(screen.getByText('อันดับ 1')).toBeVisible()
  expect(screen.getByText('ตัวอย่างที่พบสาร 2 ชนิดขึ้นไป')).toBeVisible()
})
