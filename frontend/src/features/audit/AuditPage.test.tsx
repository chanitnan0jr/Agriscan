import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleContext } from '../../shared/i18n/locale'
import { AuthContext, type AuthSession } from '../auth/auth'
import AuditPage from './AuditPage'

const session: AuthSession = { accessToken: 'token', expiresIn: 900, permissions: [], user: { id: 1, email: 'a@lab.example', name: 'Admin', role: 'administrator', must_change_password: false } }

function Location() {
  const { pathname, search } = useLocation()
  return <output aria-label="location">{pathname + search}</output>
}

function open(path = '/audit', { signedIn = true, allowed = true } = {}) {
  const spies = { onOpenSignIn: vi.fn(), forgetSession: vi.fn() }
  render(
    <MemoryRouter initialEntries={[path]}>
      <LocaleContext value={{ locale: 'en', setLocale: () => undefined }}>
        <AuthContext value={{
          session: signedIn ? session : null, initializing: false, restoreFailed: false, restoreSession: vi.fn(), login: vi.fn(), logout: vi.fn(), can: (action) => allowed && action === 'audit:view',
          forgetSession: spies.forgetSession, replaceSession: vi.fn(), renameUser: vi.fn(),
        }}>
          <AuditPage onOpenSignIn={spies.onOpenSignIn} />
          <Location />
        </AuthContext>
      </LocaleContext>
    </MemoryRouter>,
  )
  return spies
}

const location = () => screen.getByRole('status', { name: 'location' })
const empty = () => Response.json({ data: [], next_before: null })

afterEach(() => vi.restoreAllMocks())

it.each([
  [{ signedIn: false }, 'Sign in to view the activity log'],
  [{ allowed: false }, 'Only administrators can view the activity log.'],
])('asks the API for nothing without access (%o)', (access, title) => {
  const request = vi.spyOn(globalThis, 'fetch')
  open('/audit', access)
  expect(screen.getByRole('heading', { name: title })).toBeVisible()
  expect(request).not.toHaveBeenCalled()
})

it('keeps the filters in the URL and starts the list over when they change', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => empty())
  open('/audit?group=export')
  expect(screen.getByRole('heading', { level: 1, name: 'Activity log' })).toBeVisible()
  expect(await screen.findByText('No activity matches these filters.')).toBeVisible()
  await userEvent.click(screen.getByRole('checkbox', { name: 'Sign-in' }))
  expect(location()).toHaveTextContent('/audit?group=sign_in&group=export')
  await waitFor(() => expect(request).toHaveBeenLastCalledWith('/api/v1/audit-logs?group=sign_in&group=export', expect.anything()))
})

it('explains filters it does not understand instead of asking', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => empty())
  open('/audit?group=nope')
  expect(screen.getByRole('alert')).toHaveTextContent('These filters are not valid.')
  expect(request).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('link', { name: 'Clear filters' }))
  expect(await screen.findByText('No activity has been recorded yet.')).toBeVisible()
  await waitFor(() => expect(screen.getByRole('region', { name: 'Filters' })).toHaveFocus())
})

it('signs in again after the session ended', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ code: 'INVALID_TOKEN' }, { status: 401 }))
  const spies = open()
  await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }))
  expect(spies.forgetSession).toHaveBeenCalledOnce()
  expect(spies.onOpenSignIn).toHaveBeenCalledOnce()
})

const filters = () => screen.getByRole('region', { name: 'Filters' })

it('keeps focus in the sample box when Enter puts the id in the URL, and follows the URL', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => empty())
  open()
  const box = screen.getByRole('textbox', { name: 'Sample ID' })
  await userEvent.type(box, 'A-1{Enter}')
  expect(location()).toHaveTextContent('/audit?resource_type=sample&resource_id=A-1')
  expect(screen.getByRole('textbox', { name: 'Sample ID' })).toBe(box)
  expect(box).toHaveFocus()
  await userEvent.click(within(filters()).getByRole('link', { name: 'Clear filters' }))
  expect(box).toHaveValue('')
})

it.each([
  ['the person chip', '/audit?user_id=2', /Person:/],
  ['the account chip', '/audit?resource_type=user&resource_id=4', /Item:/],
])('moves focus to the filter panel after removing %s', async (_, path, name) => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => (url === '/api/v1/users/2' ? Response.json({ user: { name: 'Bee' } }) : empty()))
  open(path)
  await userEvent.click(await screen.findByRole('button', { name }))
  expect(location()).toHaveTextContent(/\/audit$/)
  expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
  await waitFor(() => expect(filters()).toHaveFocus())
})

it.each([
  ['the filter panel', '/audit?group=export', 0],
  ['an empty result', '/audit?group=export', 1],
])('moves focus to the filter panel after "Clear filters" in %s', async (_, path, index) => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => empty())
  open(path)
  await screen.findByText('No activity matches these filters.')
  const link = screen.getAllByRole('link', { name: 'Clear filters' })[index]
  if (!link) throw new Error('Expected a clear link')
  await userEvent.click(link)
  expect(location()).toHaveTextContent(/\/audit$/)
  await waitFor(() => expect(filters()).toHaveFocus())
})

it.each([
  ['the filter panel', 0],
  ['an empty log', 1],
])('throws away an id typed but not sent when a screen reader clicks "Clear filters" in %s', async (_, index) => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => empty())
  open('/audit?group=sign_in')
  await screen.findByText('No activity matches these filters.')
  const box = screen.getByRole('textbox', { name: 'Sample ID' })
  await userEvent.type(box, 'B-2')
  const link = screen.getAllByRole('link', { name: 'Clear filters' })[index]
  if (!link) throw new Error('Expected a clear link')
  fireEvent.click(link)
  await waitFor(() => expect(filters()).toHaveFocus())
  expect(box).toHaveValue('')
  expect(location()).toHaveTextContent(/^\/audit$/)
})
