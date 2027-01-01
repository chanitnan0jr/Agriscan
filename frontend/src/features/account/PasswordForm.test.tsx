import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import { changePassword } from './accountApi'
import { PasswordForm } from './PasswordForm'

const session = {
  access_token: 'fresh', expires_in: 900, permissions: [],
  user: { id: 1, email: 'a@lab.example', name: 'Nida', role: 'researcher', must_change_password: false },
}

function form(locale: Locale, hasPassword: boolean, onChanged = vi.fn(), onSignIn = vi.fn(), currentHint?: string, email: string | null = 'a@lab.example') {
  return (
    <LocaleContext value={{ locale, setLocale: () => undefined }}>
      <PasswordForm title="Password" hasPassword={hasPassword} onSignIn={onSignIn}
        save={async (current, next) => { onChanged(await changePassword(current, next, 'token')) }}
        {...(email ? { email } : {})}
        {...(currentHint ? { currentHint } : {})} />
    </LocaleContext>
  )
}

const current = () => screen.getByLabelText(/^Current password/)
const next = () => screen.getByLabelText(/^New password/)
const repeat = () => screen.getByLabelText(/^Confirm new password/)

async function fill(values: { current?: string; next: string; repeat?: string }) {
  const user = userEvent.setup()
  // Pasted, not typed: 129 characters one by one take most of a second, and run out of time on a busy computer.
  async function put(field: HTMLElement, text: string) {
    await user.click(field)
    await user.paste(text)
  }
  if (values.current) await put(current(), values.current)
  if (values.next) await put(next(), values.next)
  const again = values.repeat ?? values.next
  if (again) await put(repeat(), again)
  return user
}

afterEach(() => vi.restoreAllMocks())

it('states the length rule up front and uses the right autocomplete values', () => {
  render(form('en', true))
  expect(next()).toHaveAccessibleDescription(/Use 12–128 characters/)
  expect(current()).toHaveAttribute('autocomplete', 'current-password')
  expect(next()).toHaveAttribute('autocomplete', 'new-password')
  expect(repeat()).toHaveAttribute('autocomplete', 'new-password')
  expect(screen.getByRole('form', { name: 'Password' })).toContainElement(screen.getByDisplayValue('a@lab.example'))
  expect(screen.getByDisplayValue('a@lab.example')).toHaveAttribute('autocomplete', 'username')
  expect(screen.getByDisplayValue('a@lab.example')).not.toBeVisible()
  expect(current()).not.toHaveAccessibleDescription()
})

it('omits the hidden username input when no email is given', () => {
  render(form('en', false, vi.fn(), vi.fn(), undefined, null))
  expect(document.querySelector('input[name="username"]')).not.toBeInTheDocument()
})

it('can explain what the current password is', () => {
  render(form('en', true, vi.fn(), vi.fn(), 'The one you were given.'))
  expect(current()).toHaveAccessibleDescription('The one you were given.')
})

it('shows and hides each password field independently without submitting', async () => {
  const request = vi.spyOn(globalThis, 'fetch')
  const view = render(form('en', true))
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()

  const showCurrent = screen.getByRole('button', { name: 'Show Current password' })
  const showNew = screen.getByRole('button', { name: 'Show New password' })
  const showRepeat = screen.getByRole('button', { name: 'Show Confirm new password' })
  for (const button of [showCurrent, showNew, showRepeat]) {
    expect(button).toHaveAttribute('type', 'button')
    expect(button).toHaveAttribute('aria-pressed', 'false')
  }
  for (const input of [current(), next(), repeat()]) expect(input).toHaveAttribute('type', 'password')

  await userEvent.click(showNew)
  expect(showNew).toHaveAttribute('aria-pressed', 'true')
  expect(next()).toHaveAttribute('type', 'text')
  expect(current()).toHaveAttribute('type', 'password')
  expect(repeat()).toHaveAttribute('type', 'password')

  await userEvent.click(showCurrent)
  expect(showCurrent).toHaveAttribute('aria-pressed', 'true')
  expect(current()).toHaveAttribute('type', 'text')

  await userEvent.click(showNew)
  expect(showNew).toHaveAttribute('aria-pressed', 'false')
  expect(next()).toHaveAttribute('type', 'password')
  expect(current()).toHaveAttribute('type', 'text')

  await userEvent.click(showRepeat)
  expect(showRepeat).toHaveAttribute('aria-pressed', 'true')
  expect(repeat()).toHaveAttribute('type', 'text')
  expect(request).not.toHaveBeenCalled()

  view.rerender(form('th', true))
  expect(screen.getByRole('button', { name: 'แสดง รหัสผ่านใหม่' })).toHaveAttribute('aria-pressed', 'false')
})

it.each([
  ['', '', ['This field is required.', 'This field is required.'], 'current'],
  ['old', 'short', ['Use at least 12 characters.'], 'next'],
  ['old', 'x'.repeat(129), ['Use at most 128 characters.'], 'next'],
])('checks the input before sending and focuses the first invalid field', async (currentValue, nextValue, messages, focused) => {
  const request = vi.spyOn(globalThis, 'fetch')
  render(form('en', true))
  const user = await fill({ current: currentValue, next: nextValue })
  await user.click(screen.getByRole('button', { name: 'Change password' }))
  for (const message of new Set(messages)) expect(screen.getAllByText(message)).toHaveLength(messages.filter((m) => m === message).length)
  expect(focused === 'current' ? current() : next()).toHaveFocus()
  expect(request).not.toHaveBeenCalled()
})

it('catches a mistyped repeat, and retranslates it when the language changes', async () => {
  const view = render(form('en', false))
  const user = await fill({ next: 'a-long-new-secret', repeat: 'a-long-new-secres' })
  await user.click(screen.getByRole('button', { name: 'Set password' }))
  expect(repeat()).toHaveAccessibleDescription('The two passwords do not match.')
  expect(repeat()).toHaveFocus()
  view.rerender(form('th', false))
  expect(screen.getByText('รหัสผ่านทั้งสองช่องไม่ตรงกัน')).toBeVisible()
})

it('counts characters, not UTF-16 units', async () => {
  const request = vi.spyOn(globalThis, 'fetch')
  render(form('en', false))
  const user = await fill({ next: '🌾'.repeat(6) })
  await user.click(screen.getByRole('button', { name: 'Set password' }))
  expect(next()).toHaveAttribute('aria-invalid', 'true')
  expect(request).not.toHaveBeenCalled()
})

it.each([
  [true, 'Change password', 'Your password was changed. You stay signed in here; every other device was signed out.'],
  [false, 'Set password', 'Your password was set. You stay signed in here; every other device was signed out.'],
])('sends once, hands over the new session, clears the fields and reports success (has password: %s)', async (hasPassword, button, message) => {
  let release: (response: Response) => void = () => undefined
  const request = vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise<Response>((resolve) => { release = resolve }))
  const onChanged = vi.fn()
  render(form('en', hasPassword, onChanged))
  expect(screen.queryByLabelText(/^Current password/) !== null).toBe(hasPassword)
  const user = await fill({ ...(hasPassword ? { current: 'old-password' } : {}), next: 'a-long-new-secret' })
  await user.click(screen.getByRole('button', { name: button }))
  const busy = screen.getByRole('button', { name: 'Saving…' })
  expect(busy).toBeDisabled()
  expect(busy).toHaveAttribute('aria-busy', 'true')
  fireEvent.submit(screen.getByRole('form', { name: 'Password' }))
  expect(request).toHaveBeenCalledOnce()
  release(Response.json(session))
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(message))
  await waitFor(() => expect(screen.getByRole('status')).toHaveFocus())
  expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({ accessToken: 'fresh' }))
  expect(next()).toHaveValue('')
  expect(repeat()).toHaveValue('')
})

it('puts server field errors on their fields and focuses the first, keeping what was typed', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
    code: 'PASSWORD_INVALID',
    errors: [{ field: 'current_password', code: 'INCORRECT_PASSWORD' }, { field: 'new_password', code: 'PASSWORD_TOO_SIMILAR' }],
  }, { status: 422 }))
  const onChanged = vi.fn()
  render(form('en', true, onChanged))
  const user = await fill({ current: 'wrong-password', next: 'a-long-new-secret' })
  await user.click(screen.getByRole('button', { name: 'Change password' }))
  await waitFor(() => expect(current()).toHaveAccessibleDescription('This is not your current password.'))
  await waitFor(() => expect(current()).toHaveFocus())
  expect(next()).toHaveAccessibleDescription(/Too similar to your name/)
  expect(next()).toHaveValue('a-long-new-secret')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(onChanged).not.toHaveBeenCalled()
})

it.each([
  [429, 'Too many requests. Wait a minute and try again.'],
  [503, 'Something went wrong. Try again.'],
  [401, 'Your session has expired. Sign in again to continue.'],
])('announces HTTP %i and offers sign-in only when the session ended', async (status, message) => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ code: 'X' }, { status }))
  const onSignIn = vi.fn()
  render(form('en', false, vi.fn(), onSignIn))
  const user = await fill({ next: 'a-long-new-secret' })
  await user.click(screen.getByRole('button', { name: 'Set password' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(message)
  expect(screen.queryByRole('button', { name: 'Sign in' }) !== null).toBe(status === 401)
  if (status === 401) {
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(onSignIn).toHaveBeenCalledOnce()
  }
})
