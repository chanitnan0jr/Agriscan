import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import { LocaleContext, type Locale } from '../i18n/locale'
import { RequestAlert } from './RequestAlert'

function open(error: unknown, locale: Locale = 'en') {
  const spies = { onRetry: vi.fn(), onSignIn: vi.fn() }
  render(<LocaleContext value={{ locale, setLocale: () => undefined }}><RequestAlert error={error} {...spies} /></LocaleContext>)
  return spies
}

it('says what failed with the request id and offers to try again', async () => {
  const spies = open(new ApiError(429, 'RATE_LIMITED', '', 'req-7'))
  expect(screen.getByRole('alert')).toHaveTextContent('Too many requests. Wait a minute and try again.')
  expect(screen.getByRole('alert')).toHaveTextContent('Request ID req-7')
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(spies.onRetry).toHaveBeenCalledOnce()
  expect(spies.onSignIn).not.toHaveBeenCalled()
})

it('offers sign-in instead when the session ended, with no empty request id', async () => {
  const spies = open(new ApiError(401, 'INVALID_TOKEN', ''), 'th')
  expect(screen.getByRole('alert')).not.toHaveTextContent('รหัสคำขอ')
  await userEvent.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }))
  expect(spies.onSignIn).toHaveBeenCalledOnce()
})

it('treats an error that is not from the API as a general failure', () => {
  open(new TypeError('offline'))
  expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong. Try again.')
})
