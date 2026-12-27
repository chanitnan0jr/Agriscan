import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { AuthContext, type AuthContextValue, type AuthSession } from '../auth/auth'
import fixture from './__fixtures__/spec.json'
import ApiDocsPage from './ApiDocsPage'

const session = { accessToken: 'token-1', expiresIn: 60, user: { id: 1, email: 'a@example.invalid', name: 'A', role: 'researcher', must_change_password: false }, permissions: [] } satisfies AuthSession
const onOpenSignIn = vi.fn()
const forgetSession = vi.fn()

beforeEach(() => { Element.prototype.scrollIntoView = vi.fn() })
afterEach(() => { vi.restoreAllMocks(); onOpenSignIn.mockReset(); forgetSession.mockReset(); document.documentElement.lang = 'en' })

function open(path = '/guide/api', signedIn = true) {
  const auth: AuthContextValue = {
    session: signedIn ? session : null, initializing: false, restoreFailed: false, restoreSession: vi.fn(), login: vi.fn(async () => undefined), logout: vi.fn(async () => undefined),
    forgetSession, replaceSession: vi.fn(), renameUser: vi.fn(), can: () => false,
  }
  return render(<MemoryRouter initialEntries={[path]}><LocaleProvider><AuthContext value={auth}><Link to="#getHealth">address</Link><ApiDocsPage onOpenSignIn={onOpenSignIn} /></AuthContext></LocaleProvider></MemoryRouter>)
}

/** The endpoint cards; the scroll areas of tables are groups too. */
const cards = () => screen.queryAllByRole('group').filter((element) => element.tagName === 'DETAILS')

const respond = (body: unknown = fixture, status = 200) => vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(body, { status }))

it('asks guests to sign in without requesting the document', async () => {
  const request = vi.spyOn(globalThis, 'fetch')
  open('/guide/api', false)
  expect(screen.getByRole('heading', { name: 'Sign in to read the API reference' })).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(onOpenSignIn).toHaveBeenCalledOnce()
  expect(request).not.toHaveBeenCalled()
})

it('groups closed endpoints by tag', async () => {
  respond()
  open()
  const loading = screen.getByRole('status')
  expect(loading).toHaveTextContent('Loading the API reference…')
  expect(loading).toHaveClass('text-sm', 'font-semibold', 'text-muted')
  expect(loading.parentElement).toHaveClass('ws-state', 'ws-state-inline')
  expect(await screen.findByRole('heading', { level: 2, name: 'Samples' })).toBeVisible()
  expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Samples', 'Health', 'Error answers', 'Field error codes'])
  expect(screen.getByRole('heading', { level: 2, name: 'Health' })).toHaveClass('ws-heading')
  for (const card of cards()) expect(card).not.toHaveAttribute('open')
  expect(screen.getByRole('link', { name: 'Back to the guide' })).toHaveAttribute('href', '/guide')

})

it.each([
  ['post', 'Register a sample'], ['/HEALTH', 'Check the service'], [' register ', 'Register a sample'], ['sample post', 'Register a sample'],
])('filters by method, path and summary: %s', async (typed, shown) => {
  respond()
  open()
  await userEvent.type(await screen.findByRole('searchbox', { name: 'Filter endpoints' }), typed)
  expect(cards()).toHaveLength(1)
  expect(cards()[0]).toHaveTextContent(shown)
})

it('says when no endpoint matches', async () => {
  respond()
  open()
  await userEvent.type(await screen.findByRole('searchbox'), 'nothing like this')
  expect(cards()).toHaveLength(0)
  expect(screen.getByText('No endpoint matches this filter.')).toBeVisible()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.queryByRole('navigation', { name: 'Endpoint groups' })).not.toBeInTheDocument()
})

it('opens and focuses the endpoint named in the address, and leaves the filter its focus', async () => {
  respond()
  open('/guide/api#getHealth')
  const summary = (await screen.findByText('Check the service')).closest('summary')
  await waitFor(() => expect(summary).toHaveFocus())
  expect(await screen.findByText('No limit')).toBeVisible()
  const filter = screen.getByRole('searchbox')
  await userEvent.type(filter, 'register')
  await userEvent.clear(filter)
  expect(filter).toHaveFocus()
})

it('leaves out the shared parts a document does not have', async () => {
  respond({ openapi: '3.1.0', tags: [], paths: {} })
  open()
  expect(await screen.findByText('No endpoint matches this filter.')).toBeVisible()
  expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument()
})

it('offers a retry after a failure', async () => {
  const request = respond({ code: 'SERVICE_UNAVAILABLE' }, 503)
  open()
  expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Try again.')
  request.mockImplementation(async () => Response.json(fixture))
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  const errors = await screen.findByRole('group', { name: 'Error answers' })
  expect(within(errors).getByRole('row', { name: /code/ })).toHaveTextContent('Yes')
})

it('sends an ended session back to sign-in', async () => {
  respond({ code: 'INVALID_TOKEN' }, 401)
  open()
  await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }))
  expect(forgetSession).toHaveBeenCalledOnce()
  expect(onOpenSignIn).toHaveBeenCalledOnce()
})

it('links the tags that are shown and focuses the one followed', async () => {
  respond()
  open()
  const tags = within(await screen.findByRole('navigation', { name: 'Endpoint groups' }))
  expect(tags.getAllByRole('link').map((link) => link.textContent)).toEqual(['Samples', 'Health'])
  await userEvent.click(tags.getByRole('link', { name: 'Health' }))
  await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Health' })).toHaveFocus())
})

it('empties the filter for the endpoint the address names, and keeps that one whatever is typed', async () => {
  respond()
  open()
  const filter = await screen.findByRole('searchbox')
  await userEvent.type(filter, 'register')
  expect(cards()).toHaveLength(1)
  await userEvent.click(screen.getByRole('link', { name: 'address' }))
  expect(filter).toHaveValue('')
  const health = () => cards().find((card) => card.id === 'getHealth')
  await waitFor(() => expect(health()).toHaveAttribute('open'))
  await userEvent.type(filter, 'register')
  expect(cards().map((card) => card.id)).toEqual(['createSample', 'getHealth'])
  expect(health()).toHaveAttribute('open')
})

it('really clears the filter after an endpoint link so a later group link does not bring it back', async () => {
  respond()
  open()
  const filter = await screen.findByRole('searchbox')
  await userEvent.type(filter, 'register')
  expect(cards()).toHaveLength(1)
  await userEvent.click(screen.getByRole('link', { name: 'address' }))
  expect(filter).toHaveValue('')
  const tags = within(screen.getByRole('navigation', { name: 'Endpoint groups' }))
  await userEvent.click(tags.getByRole('link', { name: 'Health' }))
  expect(filter).toHaveValue('')
  expect(screen.getByRole('heading', { level: 2, name: 'Health' })).toBeVisible()
  expect(cards().map((card) => card.id)).toEqual(['createSample', 'getHealth'])
})

it('keeps a typed filter when following a group link that names no endpoint', async () => {
  respond()
  open()
  const filter = await screen.findByRole('searchbox')
  await userEvent.type(filter, 'register')
  const tags = within(screen.getByRole('navigation', { name: 'Endpoint groups' }))
  await userEvent.click(tags.getByRole('link', { name: 'Samples' }))
  expect(filter).toHaveValue('register')
  expect(cards().map((card) => card.id)).toEqual(['createSample'])
})

it('searches summaries in both languages so switching language does not empty the list', async () => {
  respond()
  const tree = (locale: Locale) => (
    <MemoryRouter initialEntries={['/guide/api']}>
      <LocaleContext value={{ locale, setLocale: vi.fn() }}>
        <AuthContext value={{ session, initializing: false, restoreFailed: false, restoreSession: vi.fn(), login: vi.fn(async () => undefined), logout: vi.fn(async () => undefined), forgetSession, replaceSession: vi.fn(), renameUser: vi.fn(), can: () => false }}>
          <ApiDocsPage onOpenSignIn={onOpenSignIn} />
        </AuthContext>
      </LocaleContext>
    </MemoryRouter>
  )
  const view = render(tree('en'))
  await userEvent.type(await screen.findByRole('searchbox'), 'service')
  expect(cards()).toHaveLength(1)

  view.rerender(tree('th'))
  expect(await screen.findByRole('heading', { level: 1, name: 'เอกสาร API' })).toBeVisible()
  expect(screen.getByRole('searchbox')).toHaveValue('service')
  expect(cards()).toHaveLength(1)

  await userEvent.clear(screen.getByRole('searchbox'))
  await userEvent.type(screen.getByRole('searchbox'), 'ลงทะเบียน')
  expect(cards()).toHaveLength(1)
  expect(cards()[0]).toHaveTextContent('ลงทะเบียนตัวอย่าง')
})

it('แสดงเอกสาร API เป็นภาษาไทยและกรองด้วยข้อความไทยได้', async () => {
  window.localStorage.setItem('agriscan-locale', 'th')
  respond()
  open()
  expect(screen.getByRole('status')).toHaveTextContent('กำลังโหลดเอกสาร API…')
  expect(await screen.findByRole('heading', { level: 1, name: 'เอกสาร API' })).toBeVisible()
  expect(screen.getByRole('link', { name: 'กลับไปคู่มือ' })).toHaveAttribute('href', '/guide')
  expect(await screen.findByRole('heading', { level: 2, name: 'ตัวอย่าง' })).toHaveClass('ws-heading')
  expect(document.documentElement.lang).toBe('th')

  const filter = screen.getByRole('searchbox', { name: 'กรองปลายทาง' })
  await userEvent.type(filter, 'ลงทะเบียน')
  expect(cards()).toHaveLength(1)
  expect(cards()[0]).toHaveTextContent('ลงทะเบียนตัวอย่าง')

  await userEvent.clear(filter)
  await userEvent.type(filter, 'ไม่มีปลายทางแบบนี้')
  expect(cards()).toHaveLength(0)
  expect(screen.getByText('ไม่มีปลายทางที่ตรงกับตัวกรอง')).toBeVisible()
})
