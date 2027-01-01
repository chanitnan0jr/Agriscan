import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { createQueryClient } from '../../shared/api/queryClient'
import { LocaleContext } from '../../shared/i18n/locale'
import { AuthContext, type AuthSession } from '../auth/auth'
import type { ManagedUser } from './usersApi'
import { UsersWorkspace } from './UsersWorkspace'

const me: ManagedUser = {
  id: 1, email: 'me@lab.example', name: 'Admin', role: 'administrator', is_active: true, must_change_password: false,
  google_linked: false, has_password: true, sample_count: 4, deletable: false, created_at: '2026-01-02T03:04:05Z', updated_at: 'stamp-1',
}
const bee: ManagedUser = { ...me, id: 2, name: 'Bee', email: 'bee@lab.example', role: 'researcher', sample_count: 0, deletable: true, updated_at: 'stamp-2' }
const session: AuthSession = { accessToken: 'token', expiresIn: 900, permissions: [], user: { id: 1, email: me.email, name: me.name, role: me.role, must_change_password: false } }
const secret = 'Kf3-temporary-9x'
const issued = { user: bee, temporary_password: secret, temporary_password_expires_at: '2026-01-05T03:04:00Z' }
const page = (data: ManagedUser[], extra: object = {}) => ({ data, total: data.length, page: 1, page_size: 25, ...extra })

type Reply = (method: string, path: string) => Response | Promise<Response> | undefined

const isCount = (path: string) => path.includes('page_size=1&') || path.endsWith('page_size=1')

/** The three counts above the list are answered from `rows`; lists answer with `rows` and writes are answered by `reply`. */
function server(rows: () => ManagedUser[], reply: Reply = () => undefined) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const method = init?.method ?? 'GET'
    const path = String(input)
    if (isCount(path)) {
      const filter = new URL(path, 'http://lab').searchParams
      const matching = rows().filter((user) => (filter.has('role') ? user.role === filter.get('role') : user.is_active === (filter.get('status') === 'active')))
      return Response.json(page([], { total: matching.length, page_size: 1 }))
    }
    const custom = await reply(method, path)
    return custom ?? Response.json(page(rows()))
  })
}

/** What was sent for the list and its actions, leaving the counts out. */
const sent = (request: ReturnType<typeof server>) => request.mock.calls.filter(([input]) => !isCount(String(input)))

function Location() {
  const { pathname, search } = useLocation()
  return <output aria-label="location">{pathname + search}</output>
}

function open(path = '/users') {
  const client = createQueryClient({ defaultOptions: { queries: { retry: false } } })
  const spies = { onSignIn: vi.fn(), renameUser: vi.fn() }
  render(
    <MemoryRouter initialEntries={[path]}>
      <LocaleContext value={{ locale: 'en', setLocale: () => undefined }}>
        <AuthContext value={{ session, initializing: false, restoreFailed: false, restoreSession: vi.fn(), login: vi.fn(), logout: vi.fn(), can: () => true, forgetSession: vi.fn(), replaceSession: vi.fn(), renameUser: spies.renameUser }}>
          <QueryClientProvider client={client}>
            <UsersWorkspace session={session} onSignIn={spies.onSignIn} />
            <Location />
          </QueryClientProvider>
        </AuthContext>
      </LocaleContext>
    </MemoryRouter>,
  )
  return { client, ...spies }
}

const location = () => screen.getByRole('status', { name: 'location' })
async function chooseStatus(option: string, current = 'All statuses') {
  await userEvent.click(screen.getByLabelText(`Status: ${current}`))
  await userEvent.click(screen.getByRole('radio', { name: option }))
}
const rowButton = (label: string, name = 'Bee') => screen.findByRole('button', { name: `${label} · ${name}` })
const rowSwitch = (name = 'Bee') => screen.findByRole('switch', { name: `Account status of ${name}` })
const dialog = () => within(screen.getByRole('dialog'))
const notice = (text: string) => screen.findByText(text, { selector: 'output' })

/** The password may live in the open dialog only: not in either react-query cache, the URL or web storage. */
function expectSecretNowhere(client: QueryClient) {
  const cached = JSON.stringify([
    client.getQueryCache().getAll().map((query) => query.state),
    client.getMutationCache().getAll().map((mutation) => mutation.state),
  ])
  expect(cached).not.toContain(secret)
  expect(location()).not.toHaveTextContent(secret)
  expect(JSON.stringify([window.localStorage, window.sessionStorage])).not.toContain(secret)
}

afterEach(() => vi.restoreAllMocks())

it('loads the list for the URL filters', async () => {
  const request = server(() => [me, bee])
  open('/users?role=researcher&search=bee')
  expect(screen.getByText('Loading users…')).toBeVisible()
  expect(await screen.findByRole('table', { name: 'Users list' })).toBeVisible()
  expect(request).toHaveBeenCalledWith('/api/v1/users?search=bee&role=researcher', expect.anything())
})

it('says filters in the URL are not valid, sends nothing and offers to clear them', async () => {
  const request = server(() => [bee])
  open('/users?role=guest')
  expect(screen.getByRole('alert')).toHaveTextContent('These filters are not valid.')
  expect(sent(request)).toHaveLength(0)
  await userEvent.click(within(screen.getByRole('alert')).getByRole('link', { name: 'Reset filters' }))
  expect(location()).toHaveTextContent(/^\/users$/)
  expect(await screen.findByRole('table')).toBeVisible()
})

it.each([
  ['/users', 'There are no users yet.', 'Add the first account to get started.', false],
  ['/users?status=inactive', 'No users match these filters.', 'Try another search, role or status.', true],
])('shows an empty state at %s', async (path, message, hint, filtered) => {
  server(() => [])
  open(path)
  expect(await screen.findByText(message)).toBeVisible()
  expect(screen.getByText(hint)).toBeVisible()
  expect(screen.queryByRole('link', { name: 'Reset filters' }) !== null).toBe(filtered)
  expect(screen.queryByRole('link', { name: 'Clear filters' })).not.toBeInTheDocument()
  expect(screen.queryByText(/^Showing/)).not.toBeInTheDocument()
  expect(screen.getByRole('searchbox')).toBeVisible()
})

it.each([[500, 'Something went wrong. Try again.'], [403, 'You do not have permission to do this.'], [429, 'Too many requests.']])(
  'announces a list failure (HTTP %i) with its request id and retries', async (status, message) => {
    let fail = true
    server(() => [bee], () => (fail ? Response.json({ code: 'X', request_id: 'req-9' }, { status }) : undefined))
    open()
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(screen.getByRole('alert')).toHaveTextContent('Request ID req-9')
    fail = false
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('table')).toBeVisible()
  })

it('offers sign-in when listing finds the session ended, with no request id to show', async () => {
  server(() => [], () => Response.json({}, { status: 401 }))
  const { onSignIn } = open()
  await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }))
  expect(onSignIn).toHaveBeenCalledOnce()
  expect(screen.queryByText(/Request ID/)).not.toBeInTheDocument()
})

it('moves to the last page when the URL is past it', async () => {
  server(() => [], (_, path) => (path.includes('page=9')
    ? Response.json(page([], { total: 30, page: 9 }))
    : Response.json(page([bee], { total: 30, page: 2 }))))
  open('/users?page=9')
  await waitFor(() => expect(location()).toHaveTextContent('/users?page=2'))
})

it('keeps the page size in the URL', async () => {
  server(() => [bee])
  open('/users?page=1')
  const size = await screen.findByRole('combobox', { name: 'Rows per page' })
  await userEvent.selectOptions(size, '10')
  expect(location()).toHaveTextContent('/users?page_size=10')
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Rows per page' }), '100')
  expect(location()).toHaveTextContent('/users?page_size=100')
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Rows per page' }), '25')
  expect(location()).toHaveTextContent(/^\/users$/)
})

it('writes filter changes to the URL', async () => {
  server(() => [bee])
  open()
  await chooseStatus('Active')
  expect(location()).toHaveTextContent('/users?status=active')
})

it('shows a new temporary password once, keeps it out of every cache, and drops it on close', async () => {
  server(() => [me, bee], (method) => (method === 'POST' ? Response.json(issued, { status: 201 }) : undefined))
  const { client } = open()
  await userEvent.click(screen.getByRole('button', { name: 'Add user' }))
  await userEvent.type(dialog().getByRole('textbox', { name: /^Name/ }), 'Bee')
  await userEvent.type(dialog().getByRole('textbox', { name: /^Email/ }), 'bee@lab.example')
  await userEvent.click(dialog().getByRole('button', { name: 'Create user' }))
  expect(await screen.findByRole('dialog', { name: 'User created' })).toBeVisible()
  expect(screen.getByDisplayValue(secret)).toBeVisible()
  expect(await notice('Bee was created.')).toBeVisible()
  expectSecretNowhere(client)
  await userEvent.click(dialog().getByRole('button', { name: 'Close' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.queryByDisplayValue(secret)).not.toBeInTheDocument()
  expectSecretNowhere(client)
})

it('resets a password only after confirmation and shows the new one', async () => {
  const request = server(() => [me, bee], (method) => (method === 'POST' ? Response.json(issued) : undefined))
  const { client } = open()
  await userEvent.click(await rowButton('Reset password'))
  expect(sent(request)).toHaveLength(1)
  await userEvent.click(dialog().getByRole('button', { name: 'Reset password' }))
  expect(await screen.findByRole('dialog', { name: 'Password reset' })).toBeVisible()
  expect(screen.getByDisplayValue(secret)).toBeVisible()
  expect(request).toHaveBeenCalledWith('/api/v1/users/2/reset-password', expect.objectContaining({ method: 'POST' }))
  expectSecretNowhere(client)
})

it.each([
  ['Deactivate', true, '{"updated_at":"stamp-2","is_active":false}', 'Bee was deactivated.'],
  ['Reactivate', false, '{"updated_at":"stamp-2","is_active":true}', 'Bee was reactivated.'],
])('the status switch asks to %s, sends only is_active with updated_at, announces it and focuses the notice', async (label, active, body, message) => {
  const request = server(() => [{ ...bee, is_active: active }], (method) => (method === 'PATCH' ? Response.json({ user: bee }) : undefined))
  open()
  await userEvent.click(await rowSwitch())
  expect(sent(request)).toHaveLength(1)
  await userEvent.click(dialog().getByRole('button', { name: label }))
  const announced = await notice(message)
  await waitFor(() => expect(announced).toHaveFocus())
  expect(request).toHaveBeenCalledWith('/api/v1/users/2', expect.objectContaining({ method: 'PATCH', body }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await waitFor(() => expect(sent(request)).toHaveLength(3))
})

it('leaves the status as it was when the switch is cancelled', async () => {
  const request = server(() => [bee])
  open()
  const toggle = await rowSwitch()
  await userEvent.click(toggle)
  await userEvent.click(dialog().getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(toggle).toHaveAttribute('aria-checked', 'true')
  expect(sent(request)).toHaveLength(1)
})

const kpi = (label: string) => within(screen.getByRole('navigation', { name: 'Account summary' })).getByRole('link', { name: new RegExp('^' + label) })

it('counts the whole directory, whatever the filters, and again after a deactivation', async () => {
  let rows = [me, bee]
  const request = server(() => rows, (method) => {
    if (method !== 'PATCH') return undefined
    rows = [me, { ...bee, is_active: false }]
    return Response.json({ user: bee })
  })
  open('/users?search=bee')
  await waitFor(() => expect(kpi('Active User')).toHaveTextContent('Active User2100.0%'))
  expect(kpi('Inactive User')).toHaveTextContent('Inactive User00.0%')
  expect(kpi('Researcher')).toHaveTextContent('Researcher150.0%')
  expect(request).toHaveBeenCalledWith('/api/v1/users?status=active&page_size=1', expect.anything())
  await userEvent.click(await rowSwitch())
  await userEvent.click(dialog().getByRole('button', { name: 'Deactivate' }))
  await waitFor(() => expect(kpi('Inactive User')).toHaveTextContent('Inactive User150.0%'))
  expect(kpi('Active User')).toHaveTextContent('Active User150.0%')
  expect(kpi('Total User')).toHaveTextContent('Total User2')
})

it('filters the list when clicking KPI cards and clears on Total User', async () => {
  server(() => [me, bee])
  open('/users')
  await waitFor(() => expect(kpi('Total User')).toHaveAttribute('aria-current', 'page'))
  await userEvent.click(kpi('Researcher'))
  expect(location()).toHaveTextContent(/^\/users\?role=researcher$/)
  expect(kpi('Researcher')).toHaveAttribute('aria-current', 'page')
  await userEvent.click(kpi('Total User'))
  expect(location()).toHaveTextContent(/^\/users$/)
  expect(kpi('Total User')).toHaveAttribute('aria-current', 'page')
})

it('still lists users, with dashes and no second alert, when counting fails', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => (
    isCount(String(input)) ? Response.json({}, { status: 500 }) : Response.json(page([bee]))))
  open()
  expect(await screen.findByRole('table')).toBeVisible()
  await waitFor(() => expect(screen.getByRole('navigation', { name: 'Account summary' })).toHaveAttribute('aria-busy', 'false'))
  expect(within(screen.getByRole('navigation', { name: 'Account summary' })).getAllByText('—')).toHaveLength(4)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('says how many of the matching accounts are shown, and clears the filters from there', async () => {
  server(() => [bee], (_, path) => (path.includes('role=') ? Response.json(page([bee], { total: 30 })) : undefined))
  open('/users?role=researcher')
  expect(await screen.findByText('Showing 1–1 of 30 users')).toBeVisible()
  await userEvent.click(screen.getByRole('link', { name: 'Clear filters' }))
  expect(location()).toHaveTextContent(/^\/users$/)
  expect(await screen.findByText('Showing 1–1 of 1 users')).toBeVisible()
  expect(screen.queryByRole('link', { name: 'Clear filters' })).not.toBeInTheDocument()
})

it('says it is updating while the next filters load', async () => {
  server(() => [bee], (_, path) => (path.includes('status=') ? new Promise<Response>(() => undefined) : undefined))
  open()
  await screen.findByText('Showing 1–1 of 1 users')
  await chooseStatus('Active')
  expect(screen.getByText('Updating…')).toBeVisible()
})

it('says that it is loading, not that there is nobody, while the list after an empty one loads', async () => {
  let arrive: (answer: Response) => void = () => {}
  server(() => [], (_, path) => (path.includes('status=') ? undefined : new Promise<Response>((resolve) => { arrive = resolve })))
  open('/users?status=inactive')
  await userEvent.click(await screen.findByRole('link', { name: 'Reset filters' }))
  expect(screen.getByText('Loading users…')).toBeVisible()
  expect(screen.queryByText('There are no users yet.')).not.toBeInTheDocument()
  expect(screen.queryByText('No users match these filters.')).not.toBeInTheDocument()
  await act(async () => { arrive(Response.json(page([]))) })
  expect(await screen.findByText('There are no users yet.')).toBeVisible()
})

it('deletes after confirmation, and clears the notice when the next action starts', async () => {
  let rows = [me, bee]
  const request = server(() => rows, (method) => {
    if (method !== 'DELETE') return undefined
    rows = [me]
    return new Response(null, { status: 204 })
  })
  open()
  await userEvent.click(await rowButton('Delete'))
  await userEvent.click(dialog().getByRole('button', { name: 'Delete user' }))
  expect(await notice('Bee was deleted.')).toBeVisible()
  await waitFor(() => expect(screen.queryByRole('rowheader', { name: 'Bee' })).not.toBeInTheDocument())
  expect(request).toHaveBeenCalledWith('/api/v1/users/2', expect.objectContaining({ method: 'DELETE' }))
  await userEvent.click(screen.getByRole('button', { name: 'Add user' }))
  expect(screen.queryByText('Bee was deleted.')).not.toBeInTheDocument()
})

it('sends nothing when a confirmation is cancelled', async () => {
  const request = server(() => [bee])
  open()
  await userEvent.click(await rowButton('Delete'))
  await userEvent.click(dialog().getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(sent(request)).toHaveLength(1)
})

it.each([
  [409, 'USER_HAS_ACTIVITY', 'This account has samples or history, so it cannot be deleted. Deactivate it instead.', true],
  [404, 'USER_NOT_FOUND', 'This user no longer exists.', true],
  [403, 'SCOPE_FORBIDDEN', 'You do not have permission to do this.', false],
  [429, 'RATE_LIMITED', 'Too many requests.', false],
  [500, 'X', 'Something went wrong. Try again.', false],
])('keeps the confirmation open for HTTP %i %s', async (status, code, message, refreshes) => {
  const request = server(() => [bee], (method) => (method === 'DELETE' ? Response.json({ code }, { status }) : undefined))
  open()
  await userEvent.click(await rowButton('Delete'))
  await userEvent.click(dialog().getByRole('button', { name: 'Delete user' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(message)
  expect(screen.getByRole('dialog')).toBeVisible()
  await waitFor(() => expect(sent(request)).toHaveLength(refreshes ? 3 : 2))
})

it('closes a conflicting confirmation on reload', async () => {
  const request = server(() => [bee], (method) => (method === 'PATCH' ? Response.json({ code: 'VERSION_CONFLICT' }, { status: 409 }) : undefined))
  open()
  await userEvent.click(await rowSwitch())
  await userEvent.click(dialog().getByRole('button', { name: 'Deactivate' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Reload latest' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await waitFor(() => expect(sent(request).filter(([, init]) => init?.method === 'GET').length).toBeGreaterThan(1))
})

it('signs in again when a confirmed action finds the session ended', async () => {
  server(() => [bee], (method) => (method === 'DELETE' ? Response.json({ code: 'INVALID_TOKEN' }, { status: 401 }) : undefined))
  const { onSignIn } = open()
  await userEvent.click(await rowButton('Delete'))
  await userEvent.click(dialog().getByRole('button', { name: 'Delete user' }))
  await waitFor(() => expect(onSignIn).toHaveBeenCalledOnce())
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

async function renameAndSave(name: string) {
  await userEvent.click(await rowButton('Edit', name))
  await userEvent.type(dialog().getByRole('textbox', { name: /^Name/ }), ' K')
  await userEvent.click(dialog().getByRole('button', { name: 'Save changes' }))
}

it.each([[bee, false], [me, true]])('saves an edit of %o and renames the session only for yourself', async (target, self) => {
  server(() => [me, bee], (method) => (method === 'PATCH' ? Response.json({ user: { ...target, name: `${target.name} K` } }) : undefined))
  const { renameUser } = open()
  await renameAndSave(target.name)
  expect(await notice(`${target.name} K was saved.`)).toBeVisible()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(renameUser.mock.calls).toEqual(self ? [[1, 'Admin K']] : [])
})

/** A save that conflicts, after which the single-user read answers with `latest`. */
function conflictThen(latest: () => Response, rows: () => ManagedUser[] = () => [bee], onConflict: () => void = () => undefined) {
  return server(rows, (method, path) => {
    if (method === 'PATCH') {
      onConflict()
      return Response.json({ code: 'VERSION_CONFLICT' }, { status: 409 })
    }
    return path === '/api/v1/users/2' ? latest() : undefined
  })
}

it.each([
  ['is still listed', [{ ...bee, name: 'Beatrice' }]],
  ['has left the current filter', []],
])('restarts the form from the latest copy of a user who %s', async (_, after) => {
  let rows = [bee]
  const request = conflictThen(
    () => Response.json({ user: { ...bee, name: 'Beatrice', updated_at: 'stamp-9' } }),
    () => rows,
    () => { rows = after },
  )
  open('/users?search=bee')
  await renameAndSave('Bee')
  expect(await screen.findByRole('button', { name: 'Reload latest' })).toBeVisible()
  expect(dialog().getByRole('textbox', { name: /^Name/ })).toHaveValue('Bee K')
  await userEvent.click(screen.getByRole('button', { name: 'Reload latest' }))
  await waitFor(() => expect(dialog().getByRole('textbox', { name: /^Name/ })).toHaveValue('Beatrice'))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.queryByText(/no longer exists/)).not.toBeInTheDocument()
  expect(request).toHaveBeenCalledWith('/api/v1/users/2', expect.objectContaining({ method: 'GET' }))
})

it('closes the form and says so when the user no longer exists', async () => {
  conflictThen(() => Response.json({ code: 'USER_NOT_FOUND' }, { status: 404 }))
  open()
  await renameAndSave('Bee')
  await userEvent.click(await screen.findByRole('button', { name: 'Reload latest' }))
  expect(await notice('This user no longer exists. The list has been refreshed.')).toBeVisible()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('does the same when the save itself finds the user gone', async () => {
  server(() => [bee], (method, path) => (
    method === 'PATCH' || path === '/api/v1/users/2' ? Response.json({ code: 'USER_NOT_FOUND' }, { status: 404 }) : undefined))
  open()
  await renameAndSave('Bee')
  expect(await notice('This user no longer exists. The list has been refreshed.')).toBeVisible()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('keeps the form open when reloading fails', async () => {
  conflictThen(() => Response.json({}, { status: 500 }))
  open()
  await renameAndSave('Bee')
  await userEvent.click(await screen.findByRole('button', { name: 'Reload latest' }))
  expect(await screen.findByText('Something went wrong. Try again.')).toBeVisible()
  expect(dialog().getByRole('textbox', { name: /^Name/ })).toHaveValue('Bee K')
})

it('closes the form on Cancel, and on sign-in after an expired session', async () => {
  server(() => [bee], (method) => (method === 'PATCH' ? Response.json({ code: 'INVALID_TOKEN' }, { status: 401 }) : undefined))
  const { onSignIn } = open()
  await userEvent.click(await rowButton('Edit'))
  fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await renameAndSave('Bee')
  await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }))
  expect(onSignIn).toHaveBeenCalledOnce()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('announces a network failure without a request id', async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'))
  open()
  expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Try again.')
  expect(screen.queryByText(/Request ID/)).not.toBeInTheDocument()
})

it('sends nothing from a confirmation that is not open', () => {
  const request = server(() => [bee])
  open()
  const closed = screen.getByRole('dialog', { hidden: true })
  const confirm = within(closed).getAllByRole('button', { hidden: true }).at(-1)
  if (!confirm) throw new Error('Expected a confirm button')
  fireEvent.click(confirm)
  expect(request.mock.calls.every(([, init]) => init?.method === 'GET')).toBe(true)
})

it('has nothing to reload when creating a user fails as out of date', async () => {
  const request = server(() => [bee], (method) => (method === 'POST' ? Response.json({ code: 'VERSION_CONFLICT' }, { status: 409 }) : undefined))
  open()
  await userEvent.click(screen.getByRole('button', { name: 'Add user' }))
  await userEvent.type(dialog().getByRole('textbox', { name: /^Name/ }), 'Cee')
  await userEvent.type(dialog().getByRole('textbox', { name: /^Email/ }), 'cee@lab.example')
  await userEvent.click(dialog().getByRole('button', { name: 'Create user' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Reload latest' }))
  expect(dialog().getByRole('textbox', { name: /^Name/ })).toHaveValue('Cee')
  expect(sent(request).filter(([, init]) => init?.method === 'GET')).toHaveLength(1)
})

const reloadUsers = (client: QueryClient) => act(async () => { await client.refetchQueries({ queryKey: ['users'] }) })

it('keeps the loaded accounts when loading them again fails, and retries', async () => {
  let status = 200
  server(() => [bee], () => (status === 200 ? undefined : Response.json({ code: 'X' }, { status })))
  const { client } = open('/users?role=researcher')
  const table = await screen.findByRole('table', { name: 'Users list' })
  status = 503
  await reloadUsers(client)
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent('Something went wrong. Try again.')
  expect(alert.compareDocumentPosition(table)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  expect(screen.getByRole('table', { name: 'Users list' })).toBe(table)
  status = 200
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  expect(screen.getByRole('table', { name: 'Users list' })).toBe(table)
})

it.each([401, 403])('takes the loaded accounts away when loading them again answers %i', async (status) => {
  let fail = false
  server(() => [bee], () => (fail ? Response.json({ code: 'X' }, { status }) : undefined))
  const { client } = open('/users?role=researcher')
  await screen.findByRole('table')
  fail = true
  await reloadUsers(client)
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
})

it('keeps the empty answer and its filter reset when loading again fails', async () => {
  let fail = false
  server(() => [], () => (fail ? Response.json({ code: 'X' }, { status: 503 }) : undefined))
  const { client } = open('/users?status=inactive')
  await screen.findByText('No users match these filters.')
  fail = true
  await reloadUsers(client)
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(screen.getByText('No users match these filters.')).toBeVisible()
  expect(screen.queryByRole('link', { name: 'Clear filters' })).not.toBeInTheDocument()
})

it('shows no rows of the old filter when the new one fails to load', async () => {
  let fail = false
  server(() => [bee], () => (fail ? Response.json({ code: 'X' }, { status: 503 }) : undefined))
  open()
  await screen.findByRole('table', { name: 'Users list' })
  fail = true
  await chooseStatus('Active')
  expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Try again.')
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.queryByText(/^Showing/)).not.toBeInTheDocument()
})
