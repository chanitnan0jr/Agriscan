import { render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { KpiRow, type KpiCard } from './KpiRow'

const icon = 'M4 4h16v16H4z'
const cards: readonly KpiCard[] = [
  { key: 'all', label: 'All', value: 0, caption: 'Everything', badge: 'Total', tone: 'neutral', icon },
  { key: 'bad', label: 'Bad', value: 7, caption: 'Needs a look', badge: 'Act', tone: 'flagged', icon, highlight: true },
  { key: 'unknown', label: 'Unknown', value: null, caption: 'Hidden caption', badge: 'Hidden badge', tone: 'completed', icon },
]

function card(label: string) {
  const root = screen.getByText(label, { selector: 'dt' }).parentElement
  if (!root) throw new Error('Missing KPI card')
  return { root, ...within(root) }
}

it('shows each count with its caption and toned badge, tinting only the highlighted card', () => {
  render(<KpiRow label="Summary" busy={false} cards={cards} />)
  expect(screen.getByRole('region', { name: 'Summary' })).toHaveAttribute('aria-busy', 'false')
  expect(card('All').getByText('0', { selector: 'dd' })).toBeVisible()
  expect(card('All').getByText('Everything')).toBeVisible()
  expect(card('All').getByText('Total')).toHaveAttribute('data-tone', 'neutral')
  expect(card('All').root).not.toHaveAttribute('data-highlight')
  expect(card('Bad').root).toHaveAttribute('data-highlight', 'true')
  expect(card('Bad').root).toHaveAttribute('data-tone', 'flagged')
})

it('shows a dash without caption or badge for an unknown count', () => {
  render(<KpiRow label="Summary" busy cards={cards} />)
  expect(card('Unknown').getByText('—')).toBeVisible()
  expect(screen.queryByText('Hidden caption')).not.toBeInTheDocument()
  expect(screen.queryByText('Hidden badge')).not.toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'Summary' })).toHaveAttribute('aria-busy', 'true')
})
