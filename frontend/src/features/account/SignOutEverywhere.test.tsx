import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { ApiError } from '../../shared/api/client'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import { AuthContext } from '../auth/auth'
import { SignOutEverywhere } from './SignOutEverywhere'

function open(logout: (everywhere?: boolean) => Promise<void>, locale: Locale = 'en') {
  const onSignIn = vi.fn()
  render(
    <LocaleContext value={{ locale, setLocale: () => undefined }}>
      <AuthContext value={{
        session: null, initializing: false, restoreFailed: false, restoreSession: vi.fn(), login: vi.fn(), logout, can: () => false, forgetSession: vi.fn(), replaceSession: vi.fn(), renameUser: vi.fn(),
      }}>
        <SignOutEverywhere onSignIn={onSignIn} />
      </AuthContext>
    </LocaleContext>,
  )
  return onSignIn
}

it('signs out of every device, once per press', async () => {
  let finish: () => void = () => undefined
  const logout = vi.fn(() => new Promise<void>((resolve) => { finish = resolve }))
  open(logout)
  await userEvent.click(screen.getByRole('button', { name: 'Sign out of all devices' }))
  const pending = screen.getByRole('button', { name: 'Signing out…' })
  expect(pending).toBeDisabled()
  expect(pending).toHaveAttribute('aria-busy', 'true')
  await userEvent.click(pending)
  expect(logout.mock.calls).toEqual([[true]])
  finish()
  expect(await screen.findByRole('button', { name: 'Sign out of all devices' })).toBeEnabled()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('says that it failed, and clears that when it is tried again', async () => {
  const logout = vi.fn<(everywhere?: boolean) => Promise<void>>().mockRejectedValueOnce(new ApiError(503, 'SERVICE_UNAVAILABLE', '')).mockResolvedValue(undefined)
  open(logout, 'th')
  const button = screen.getByRole('button', { name: 'ออกจากระบบทุกอุปกรณ์' })
  await userEvent.click(button)
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(button).toBeEnabled()
  await userEvent.click(button)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(logout).toHaveBeenCalledTimes(2)
})

it('offers to sign in again when the session has already ended', async () => {
  const onSignIn = open(vi.fn().mockRejectedValue(new ApiError(401, 'INVALID_TOKEN', '')))
  await userEvent.click(screen.getByRole('button', { name: 'Sign out of all devices' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }))
  expect(onSignIn).toHaveBeenCalledOnce()
})
