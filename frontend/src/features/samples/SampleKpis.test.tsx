import { render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import { SampleKpis, type SampleKpiStats } from './SampleKpis'

const stats: SampleKpiStats = { total: 40, counts: { pending: 4, in_progress: 6, completed: 22, flagged: 8 } }

function show(value: SampleKpiStats | null, locale: Locale = 'en') {
  render(<LocaleContext value={{ locale, setLocale: () => undefined }}><SampleKpis stats={value} /></LocaleContext>)
}

function card(label: string) {
  const term = screen.getByText(label, { selector: 'dt' })
  const root = term.parentElement
  if (!root) throw new Error('Missing KPI card')
  return within(root)
}

it('shows the four whole-set totals with shares, badges and tones in English', () => {
  show(stats)
  const cards = [
    ['Total samples', '40', 'Matching current filters', 'Total', 'neutral'],
    ['Completed', '22', '55% of total', 'Completed', 'completed'],
    ['In analysis', '10', '25% in processing queue', 'In queue', 'in_progress'],
    ['Flagged', '8', '20% need action', 'Action required', 'flagged'],
  ] as const
  for (const [label, value, caption, badge, tone] of cards) {
    const kpi = card(label)
    expect(kpi.getByText(value, { selector: 'dd' })).toBeVisible()
    expect(kpi.getByText(caption)).toBeVisible()
    expect(kpi.getByText(badge, { selector: '.ws-badge' })).toHaveAttribute('data-tone', tone)
    expect(screen.getByText(label, { selector: 'dt' }).parentElement).toHaveAttribute('data-tone', tone)
  }
  expect(screen.getByRole('region', { name: 'Sample status summary' })).toHaveAttribute('aria-busy', 'false')
})

it('localizes the cards in Thai', () => {
  show(stats, 'th')
  expect(card('ตัวอย่างทั้งหมด').getByText('ตามตัวกรองปัจจุบัน')).toBeVisible()
  expect(card('เสร็จแล้ว').getByText('55% ของทั้งหมด')).toBeVisible()
  expect(card('กำลังดำเนินการ').getByText('25% อยู่ในคิว')).toBeVisible()
  expect(card('กำลังดำเนินการ').getByText('ในคิว', { selector: '.ws-badge' })).toBeVisible()
  expect(card('ต้องตรวจสอบ').getByText('20% ต้องดำเนินการ')).toBeVisible()
  expect(card('ต้องตรวจสอบ').getByText('ต้องดำเนินการ', { selector: '.ws-badge' })).toBeVisible()
})

it('rounds shares and reports 0% for every status when the total is 0', () => {
  show({ total: 3, counts: { pending: 1, in_progress: 0, completed: 2, flagged: 0 } })
  expect(card('Completed').getByText('67% of total')).toBeVisible()
  expect(card('In analysis').getByText('33% in processing queue')).toBeVisible()
  expect(card('Flagged').getByText('0% need action')).toBeVisible()
})

it('handles an empty set without dividing by zero', () => {
  show({ total: 0, counts: { pending: 0, in_progress: 0, completed: 0, flagged: 0 } })
  expect(card('Total samples').getByText('0', { selector: 'dd' })).toBeVisible()
  expect(card('Completed').getByText('0% of total')).toBeVisible()
  expect(card('In analysis').getByText('0% in processing queue')).toBeVisible()
})

it('shows dashes without captions or badges while loading', () => {
  show(null)
  expect(screen.getAllByText('—')).toHaveLength(4)
  expect(screen.queryByText(/%/)).not.toBeInTheDocument()
  expect(screen.queryByText('Matching current filters')).not.toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'Sample status summary' })).toHaveAttribute('aria-busy', 'true')
  expect(screen.queryByText('Action required')).not.toBeInTheDocument()
  expect(document.querySelector('.ws-badge')).toBeNull()
})
