import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import type { ManagedUser } from './usersApi'
import { UserFormDialog } from './UserFormDialog'

const stored: ManagedUser = {
  id: 2, email: 'bee@lab.example', name: 'Bee', role: 'researcher', is_active: true, must_change_password: false,
  google_linked: false, has_password: true, sample_count: 0, deletable: true, created_at: 'then', updated_at: 'stamp',
}

function open({ user = null as ManagedUser | null, self = false, locale = 'en' as Locale } = {}) {
  const spies = { onClose: vi.fn(), onSaved: vi.fn(), onReload: vi.fn(async () => undefined), onSignIn: vi.fn() }
  const view = render(
    <LocaleContext value={{ locale, setLocale: () => undefined }}>
      <UserFormDialog user={user} self={self} token="token" {...spies} />
    </LocaleContext>,
  )
  return { ...spies, ...view }
}

const name = () => screen.getByRole('textbox', { name: /^Name/ })
const email = () => screen.getByRole('textbox', { name: /^Email address/ })
const role = () => screen.getByRole('combobox', { name: /^Role/ })
const button = (label: string) => screen.getByRole('button', { name: label })
const cancelEvent = () => fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))
const respond = (payload: unknown, status = 200) => vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(payload, { status }))

afterEach(() => vi.restoreAllMocks())

it('creates a user and reports the temporary password to its caller only', async () => {
  const issued = { user: stored, temporary_password: 'secret-temporary', temporary_password_expires_at: 'later' }
  const request = respond(issued, 201)
  const spies = open()
  expect(screen.getByRole('dialog', { name: 'Add user' })).toBeVisible()
  await userEvent.type(name(), ' Bee ')
  await userEvent.type(email(), 'bee@lab.example')
  await userEvent.selectOptions(role(), 'administrator')
  await userEvent.click(button('Create user'))
  await waitFor(() => expect(spies.onSaved).toHaveBeenCalledWith({ kind: 'created', result: issued }))
  expect(request).toHaveBeenCalledWith('/api/v1/users', expect.objectContaining({ method: 'POST', body: '{"email":"bee@lab.example","name":"Bee","role":"administrator"}' }))
})

it('checks required fields first, summarizes them and focuses the first', async () => {
  const request = vi.spyOn(globalThis, 'fetch')
  open()
  await userEvent.click(button('Create user'))
  expect(screen.getByRole('alert')).toHaveTextContent('Check these fields before savingName: This field is required.Email address: This field is required.')
  expect(name()).toHaveAccessibleDescription('This field is required.')
  expect(name()).toHaveFocus()
  expect(request).not.toHaveBeenCalled()
})

it.each([
  ['en', 'DUPLICATE_EMAIL', 'An account with this email address already exists.'],
  ['en', 'INVALID_EMAIL', 'Enter a valid email address.'],
  ['th', 'DUPLICATE_EMAIL', 'มีบัญชีที่ใช้อีเมลนี้อยู่แล้ว'],
  ['en', 'SOMETHING_NEW', 'server words'],
] as const)('puts a server field error on its field (%s %s)', async (locale, code, message) => {
  respond({ code: 'USER_INVALID', errors: [{ field: 'email', code, message: 'server words' }] }, 422)
  open({ user: stored, locale })
  const field = screen.getByRole('textbox', { name: locale === 'th' ? /^อีเมล/ : /^Email address/ })
  await userEvent.type(field, 'x')
  await userEvent.click(button(locale === 'th' ? 'บันทึกการเปลี่ยนแปลง' : 'Save changes'))
  await waitFor(() => expect(field).toHaveAccessibleDescription(expect.stringContaining(message)))
  await waitFor(() => expect(field).toHaveFocus())
  expect(field).toHaveValue('bee@lab.examplex')
})

it('still says what is wrong when the error names no field of the form', async () => {
  respond({ code: 'USER_INVALID', errors: [{ field: 'body', code: 'NO_UPDATABLE_FIELDS' }] }, 422)
  open({ user: stored })
  await userEvent.type(name(), 'x')
  await userEvent.click(button('Save changes'))
  expect(await screen.findByRole('alert')).toHaveTextContent('There are no changes to save.')
})

it('sends updated_at with only the changed fields, warning about sign-out for email or role', async () => {
  const request = respond({ user: { ...stored, role: 'administrator' } })
  const spies = open({ user: stored })
  expect(button('Save changes')).toBeDisabled()
  expect(screen.getByText('Nothing has changed yet.')).toBeVisible()
  fireEvent.submit(screen.getByRole('form', { name: 'Edit user' }))
  expect(request).not.toHaveBeenCalled()
  expect(screen.queryByText(/signs this person out/)).not.toBeInTheDocument()
  expect(email()).toHaveAccessibleDescription(/^Changing the email address also unlinks their Google account\./)
  await userEvent.selectOptions(role(), 'administrator')
  expect(screen.getByText(/signs this person out on every device/)).toBeVisible()
  await userEvent.click(button('Save changes'))
  await waitFor(() => expect(spies.onSaved).toHaveBeenCalledWith({ kind: 'updated', user: { ...stored, role: 'administrator' } }))
  expect(request).toHaveBeenCalledWith('/api/v1/users/2', expect.objectContaining({ method: 'PATCH', body: '{"updated_at":"stamp","role":"administrator"}' }))
})

it('lets you change only the name of your own account', async () => {
  respond({ user: stored })
  open({ user: stored, self: true })
  expect(screen.getByText(/This is your own account/)).toBeVisible()
  expect(email()).toHaveAttribute('readonly')
  expect(email()).not.toHaveAccessibleDescription()
  expect(role()).toBeDisabled()
})

it('blocks closing and a second save while pending', async () => {
  let release: (response: Response) => void = () => undefined
  const request = vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise<Response>((resolve) => { release = resolve }))
  const spies = open({ user: stored })
  await userEvent.type(name(), 'x')
  await userEvent.click(button('Save changes'))
  expect(button('Saving…')).toBeDisabled()
  expect(button('Cancel')).toBeDisabled()
  fireEvent.submit(screen.getByRole('form', { name: 'Edit user' }))
  cancelEvent()
  expect(spies.onClose).not.toHaveBeenCalled()
  expect(request).toHaveBeenCalledOnce()
  release(Response.json({ user: stored }))
  await waitFor(() => expect(spies.onSaved).toHaveBeenCalledOnce())
})

it('closes with Cancel or Escape and returns focus to the opener', async () => {
  const opener = document.body.appendChild(document.createElement('button'))
  opener.focus()
  const spies = open()
  await userEvent.click(button('Cancel'))
  cancelEvent()
  expect(spies.onClose).toHaveBeenCalledTimes(2)
  spies.unmount()
  expect(opener).toHaveFocus()
  opener.remove()
})

it('keeps the typed text on a version conflict until the latest copy is asked for', async () => {
  respond({ code: 'VERSION_CONFLICT' }, 409)
  const spies = open({ user: stored })
  await userEvent.type(name(), 'x')
  await userEvent.click(button('Save changes'))
  expect(await screen.findByRole('alert')).toHaveTextContent('Someone else changed this user first')
  expect(name()).toHaveValue('Beex')
  expect(spies.onReload).not.toHaveBeenCalled()
  await userEvent.click(button('Reload latest'))
  expect(spies.onReload).toHaveBeenCalledOnce()
})

it('has the list refreshed when the user is already gone', async () => {
  respond({ code: 'USER_NOT_FOUND' }, 404)
  const spies = open({ user: stored })
  await userEvent.type(name(), 'x')
  await userEvent.click(button('Save changes'))
  await waitFor(() => expect(spies.onReload).toHaveBeenCalledOnce())
})

it.each([
  [409, 'SELF_CHANGE_FORBIDDEN', 'You cannot do this to your own account.'],
  [403, 'SCOPE_FORBIDDEN', 'You do not have permission to do this.'],
  [429, 'RATE_LIMITED', 'Too many requests. Wait a minute and try again.'],
  [500, 'X', 'Something went wrong. Try again.'],
])('explains HTTP %i %s', async (status, code, message) => {
  respond({ code }, status)
  open({ user: stored })
  await userEvent.type(name(), 'x')
  await userEvent.click(button('Save changes'))
  expect(await screen.findByRole('alert')).toHaveTextContent(message)
  expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument()
})

it('offers to sign in again when the session ended', async () => {
  respond({ code: 'INVALID_TOKEN' }, 401)
  const spies = open({ user: stored })
  await userEvent.type(name(), 'x')
  await userEvent.click(button('Save changes'))
  await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }))
  expect(spies.onSignIn).toHaveBeenCalledOnce()
})

it('keeps the input and says why when the latest copy cannot be fetched', async () => {
  respond({ code: 'VERSION_CONFLICT' }, 409)
  const spies = open({ user: stored })
  let fail: (error: Error) => void = () => undefined
  spies.onReload.mockImplementation(() => new Promise<undefined>((_resolve, reject) => { fail = reject }))
  await userEvent.type(name(), 'x')
  await userEvent.click(button('Save changes'))
  await userEvent.click(await screen.findByRole('button', { name: 'Reload latest' }))
  // Nothing can dismiss the form while the copy is on its way.
  expect(button('Cancel')).toBeDisabled()
  cancelEvent()
  expect(spies.onClose).not.toHaveBeenCalled()
  await act(async () => { fail(new TypeError('offline')) })
  expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong. Try again.')
  expect(name()).toHaveValue('Beex')
  expect(button('Cancel')).toBeEnabled()
})

it('tells a Google-only account holder apart in the email note', () => {
  open({ user: stored })
  expect(screen.getByText(/Someone who only signs in with Google will need a password reset afterwards\./)).toBeVisible()
})

it('is a pop-up with a close button, which waits for a save to finish', async () => {
  let release: (response: Response) => void = () => undefined
  vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise<Response>((resolve) => { release = resolve }))
  const spies = open({ user: stored })
  expect(screen.getByRole('heading', { name: 'Edit user' })).toHaveFocus()
  await userEvent.click(button('Close'))
  expect(spies.onClose).toHaveBeenCalledOnce()
  await userEvent.type(name(), 'x')
  await userEvent.click(button('Save changes'))
  await userEvent.click(button('Close'))
  expect(spies.onClose).toHaveBeenCalledOnce()
  release(Response.json({ user: stored }))
  await waitFor(() => expect(spies.onSaved).toHaveBeenCalledOnce())
})

it('starts at Researcher, offers all five roles in order and describes the selected role', async () => {
  open()
  expect(role()).toHaveValue('researcher')
  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
    'Administrator', 'Head researcher', 'Researcher', 'Research assistant', 'General user',
  ])
  expect(role()).toHaveAccessibleDescription('Can add samples and edit, import results for, and view all lab samples.')
  await userEvent.selectOptions(role(), 'research_assistant')
  expect(role()).toHaveAccessibleDescription('Can add samples, view all lab samples, and edit or import results for their own samples.')
  await userEvent.selectOptions(role(), 'user')
  expect(role()).toHaveAccessibleDescription('Can view the home page, guide and public dashboard.')
})

it('shows the saved role label and updates the role description in Thai', async () => {
  open({ user: { ...stored, role: 'head_researcher' }, locale: 'th' })
  const control = screen.getByRole('combobox', { name: /^บทบาท/ })
  expect(control).toHaveDisplayValue('หัวหน้านักวิจัย')
  expect(control).toHaveAccessibleDescription('เพิ่มตัวอย่าง และดู แก้ไข หรือนำเข้าผลตรวจของตัวอย่างทั้งห้องปฏิบัติการได้')
  await userEvent.selectOptions(control, 'research_assistant')
  expect(control).toHaveAccessibleDescription('เพิ่มตัวอย่าง ดูตัวอย่างทั้งห้องปฏิบัติการ และแก้ไขหรือนำเข้าผลตรวจของตัวอย่างที่ตนบันทึกได้')
})

it('shows an unknown saved role as sent', () => {
  open({ user: { ...stored, role: 'auditor' } })
  expect(role()).toHaveDisplayValue('auditor')
})
