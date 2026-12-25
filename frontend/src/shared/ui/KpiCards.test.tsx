import { render, screen, within } from '@testing-library/react'
import { FlaskConical, Users } from 'lucide-react'
import { MemoryRouter } from 'react-router'
import { expect, it } from 'vitest'
import { KpiCards } from './KpiCards'

it('renders clickable KPI cards with counts, optional shares, tones, active state, and hidden icon wrappers', () => {
  render(
    <MemoryRouter>
      <KpiCards
        label="Summary"
        busy={false}
        items={[
          { key: 'total', label: 'Total', value: 10, to: '/items', tone: 'brand', active: true, Icon: Users },
          { key: 'active', label: 'Active', value: 7, share: '70.0%', to: '/items?state=active', tone: 'success', active: false, Icon: FlaskConical },
        ]}
      />
    </MemoryRouter>,
  )

  const nav = screen.getByRole('navigation', { name: 'Summary' })
  expect(nav).toHaveAttribute('aria-busy', 'false')

  const total = within(nav).getByRole('link', { name: 'Total10' })
  expect(total).toHaveAttribute('href', '/items')
  expect(total).toHaveAttribute('data-tone', 'brand')
  expect(total).toHaveAttribute('aria-current', 'page')
  expect(total.querySelector('.ws-kpi-pct')).toBeNull()
  expect(total.querySelector('.ws-kpi-icon')).toHaveAttribute('aria-hidden', 'true')

  const active = within(nav).getByRole('link', { name: 'Active770.0%' })
  expect(active).toHaveAttribute('href', '/items?state=active')
  expect(active).toHaveAttribute('data-tone', 'success')
  expect(active).not.toHaveAttribute('aria-current')
  expect(active.querySelector('.ws-kpi-icon')).toHaveAttribute('aria-hidden', 'true')
})

it('shows dashes and hides shares while busy', () => {
  render(
    <MemoryRouter>
      <KpiCards
        label="Summary"
        busy
        items={[
          { key: 'total', label: 'Total', value: null, share: null, to: '/items', tone: 'neutral', active: false, Icon: Users },
        ]}
      />
    </MemoryRouter>,
  )

  const nav = screen.getByRole('navigation', { name: 'Summary' })
  expect(nav).toHaveAttribute('aria-busy', 'true')
  expect(within(nav).getByText('—')).toBeVisible()
  expect(nav.querySelector('.ws-kpi-pct')).toBeNull()
})

