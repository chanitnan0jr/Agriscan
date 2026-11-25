import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { ApiError } from '../../shared/api/client'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { SampleError } from './SampleError'

it.each([
  [400, 'Check the filters'], [401, 'Your session has expired'], [403, 'You do not have access'], [404, 'Sample not found'],
])('renders the expected state for %i', async (status, message) => {
  const signIn = vi.fn()
  render(<LocaleProvider><SampleError error={new ApiError(status, 'ERROR', 'Failed', 'ref-123')} onRetry={vi.fn()} onSignIn={signIn} /></LocaleProvider>)
  const alert = within(screen.getByRole('alert'))
  expect(alert.getByText(message, { exact: false })).toBeVisible()
  expect(alert.getByText('Request ID ref-123')).toBeVisible()
  expect(alert.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
  if (status === 401) {
    await userEvent.click(alert.getByRole('button', { name: 'Sign in' }))
    expect(signIn).toHaveBeenCalledOnce()
  } else {
    expect(alert.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument()
  }
})

it('lets users retry transient errors without showing sign-in button', async () => {
  const retry = vi.fn()
  render(<LocaleProvider><SampleError error={new Error('offline')} onRetry={retry} onSignIn={vi.fn()} /></LocaleProvider>)
  const alert = within(screen.getByRole('alert'))
  expect(alert.getByText('Could not load the samples.')).toBeVisible()
  expect(alert.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument()
  await userEvent.click(alert.getByRole('button', { name: 'Retry' }))
  expect(retry).toHaveBeenCalledOnce()
})
