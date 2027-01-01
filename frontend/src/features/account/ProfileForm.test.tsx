import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import type { Account } from './accountApi'
import { ProfileForm } from './ProfileForm'

const account: Account = {
  email: 'a@lab.example', name: 'Nida', role: 'researcher', has_password: true, must_change_password: false,
  google_email: null, created_at: '2026-01-02T03:04:05Z',
}

function open(props: { locale?: Locale; role?: string; name?: string } = {}) {
  const onSaved = vi.fn()
  const onSignIn = vi.fn()
  render(
    <LocaleContext value={{ locale: props.locale ?? 'en', setLocale: () => undefined }}>
      <ProfileForm account={{ ...account, role: props.role ?? account.role, name: props.name ?? account.name }} token="token" onSaved={onSaved} onSignIn={onSignIn} />
    </LocaleContext>,
  )
  return { onSaved, onSignIn }
}

const name = () => screen.getByRole('textbox', { name: /^Display name/ })
const save = () => screen.getByRole('button', { name: 'Save name' })

afterEach(() => vi.restoreAllMocks())

it('shows saved identity, role badge, and read-only email with note', async () => {
  open({ name: 'Dev Admin', role: 'administrator' })
  const avatar = screen.getByText('DA')
  expect(avatar).toHaveAttribute('aria-hidden', 'true')
  expect(screen.getByText('Dev Admin')).toBeVisible()
  expect(screen.getByText('Role')).toBeInTheDocument()
  expect(screen.getByText('Administrator')).toBeVisible()
  expect(screen.queryByRole('textbox', { name: 'Role' })).not.toBeInTheDocument()

  const email = screen.getByRole('textbox', { name: 'Email address' })
  expect(email).toHaveValue('a@lab.example')
  expect(email).toHaveAttribute('readonly')
  expect(email).toHaveAccessibleDescription('Only an administrator can change your email or role.')
  expect(save()).toBeDisabled()

  // Typing a draft must not alter the displayed saved name or initials.
  await userEvent.type(name(), ' Draft')
  expect(screen.getByText('Dev Admin')).toBeVisible()
  expect(screen.getByText('DA')).toBeVisible()
  expect(screen.queryByText('Dev Admin Draft')).not.toBeInTheDocument()
})

it('renders a 255-character spaceless name with two-letter initials', () => {
  const longName = 'A'.repeat(255)
  open({ name: longName })
  expect(screen.getByText('AA')).toHaveAttribute('aria-hidden', 'true')
  expect(screen.getByText(longName)).toBeVisible()
})

it.each([['administrator', 'ผู้ดูแลระบบ'], ['auditor', 'auditor']])('labels the %s role in Thai', (role, label) => {
  open({ locale: 'th', role })
  expect(screen.getByText('บทบาท')).toBeInTheDocument()
  expect(screen.getByText(label)).toBeVisible()
})

it('saves the trimmed name, reports it and hands the account back', async () => {
  let release: (response: Response) => void = () => undefined
  const request = vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise<Response>((resolve) => { release = resolve }))
  const { onSaved } = open()
  await userEvent.clear(name())
  await userEvent.type(name(), '  Nida K  ')
  await userEvent.click(save())
  expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled()
  fireEvent.submit(screen.getByRole('form', { name: 'Profile' }))
  expect(request).toHaveBeenCalledOnce()
  expect(request).toHaveBeenCalledWith('/api/v1/auth/account', expect.objectContaining({ body: '{"name":"Nida K"}' }))
  release(Response.json({ ...account, name: 'Nida K' }))
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Your name was saved.'))
  await waitFor(() => expect(screen.getByRole('status')).toHaveFocus())
  expect(name()).toHaveValue('Nida K')
  expect(onSaved).toHaveBeenCalledWith({ ...account, name: 'Nida K' })
})

it('sends nothing for an unchanged name, even with Enter', async () => {
  const request = vi.spyOn(globalThis, 'fetch')
  open()
  await userEvent.type(name(), ' ')
  fireEvent.submit(screen.getByRole('form', { name: 'Profile' }))
  expect(request).not.toHaveBeenCalled()
})

it('asks for a name before sending', async () => {
  const request = vi.spyOn(globalThis, 'fetch')
  open()
  await userEvent.clear(name())
  await userEvent.click(save())
  expect(name()).toHaveAccessibleDescription('This field is required.')
  expect(name()).toHaveFocus()
  expect(request).not.toHaveBeenCalled()
})

it('puts a server field error on the name', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ code: 'ACCOUNT_INVALID', errors: [{ field: 'name', code: 'VALIDATION_ERROR' }] }, { status: 422 }))
  const { onSaved } = open()
  await userEvent.type(name(), 'x')
  await userEvent.click(save())
  await waitFor(() => expect(name()).toHaveAccessibleDescription('This value cannot be saved.'))
  await waitFor(() => expect(name()).toHaveFocus())
  expect(name()).toHaveValue('Nidax')
  expect(onSaved).not.toHaveBeenCalled()
})

it('offers sign-in when the session ended', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ code: 'INVALID_TOKEN' }, { status: 401 }))
  const { onSignIn } = open()
  await userEvent.type(name(), 'x')
  await userEvent.click(save())
  await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }))
  expect(onSignIn).toHaveBeenCalledOnce()
})
