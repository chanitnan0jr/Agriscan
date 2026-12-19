import { render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { DashboardCard } from './DashboardCard'

it('renders a labelled section with title, subtitle, actions and a padded body', () => {
  render(<DashboardCard title="Risk" subtitle="Signals" actions={<button type="button">Act</button>}><p>Body</p></DashboardCard>)
  const card = within(screen.getByRole('region', { name: 'Risk' }))
  expect(card.getByRole('heading', { level: 2, name: 'Risk' })).toHaveClass('db-card-title')
  expect(card.getByText('Signals')).toHaveClass('db-card-sub')
  expect(card.getByRole('button', { name: 'Act' }).parentElement).toHaveClass('db-card-actions')
  expect(card.getByText('Body').parentElement).toHaveClass('db-card-body')
})

it('omits the subtitle and actions when absent and lets flush content skip the body padding', () => {
  const { container } = render(<DashboardCard title="Flat" flush><p>Tiles</p></DashboardCard>)
  expect(container.querySelector('.db-card-sub')).toBeNull()
  expect(container.querySelector('.db-card-actions')).toBeNull()
  expect(screen.getByText('Tiles').parentElement).not.toHaveClass('db-card-body')
})
