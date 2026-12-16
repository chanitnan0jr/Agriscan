import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import PublicDashboardPage from './PublicDashboardPage'

it('renders the page title inside the workspace page frame', () => {
  render(<LocaleProvider><PublicDashboardPage /></LocaleProvider>)
  expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' }).closest('section')).toHaveClass('ws-page')
  expect(screen.getByText('Draft slot — Public Dashboard')).toBeVisible()
})
