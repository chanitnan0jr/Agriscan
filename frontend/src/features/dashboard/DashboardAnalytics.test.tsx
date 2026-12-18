import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { DashboardAnalytics } from './DashboardAnalytics'
import fixture from './__fixtures__/response.json'

it('shows the legacy analysis sections and unmounts charts while collapsed', async () => {
  render(<LocaleProvider><DashboardAnalytics sections={fixture.sections} /></LocaleProvider>)
  const user = userEvent.setup()
  const toggle = screen.getByRole('button', { name: 'Analytics & Trends' })
  expect(screen.getByRole('table', { name: 'Regional heatmap' })).toBeVisible()
  expect(screen.getByRole('heading', { name: 'Co-contamination' })).toBeVisible()
  await user.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Co-contamination' })).not.toBeInTheDocument()
  await user.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('table', { name: 'Regional heatmap' })).toBeVisible()
})
