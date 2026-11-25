import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { AuthContext, type AuthContextValue } from '../features/auth/auth'
import { LocaleProvider } from '../shared/i18n/LocaleProvider'
import { AppRoutes } from './AppRoutes'

const permission = { action: 'sample:view_list_detail', data_scope: 'own_samples' }
const signedIn: AuthContextValue = {
  session: {
    accessToken: 'access',
    expiresIn: 60,
    user: { id: 10, email: 'a@example.invalid', name: 'Researcher A', role: 'researcher' },
    permissions: [permission],
  },
  initializing: false,
  login: vi.fn(async () => undefined),
  logout: vi.fn(async () => undefined),
  can: (action) => action === permission.action,
  forgetSession: vi.fn(),
}

function open(path: string, auth: AuthContextValue) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <LocaleProvider>
        <AuthContext value={auth}>
          <AppRoutes />
        </AuthContext>
      </LocaleProvider>
    </MemoryRouter>,
  )
}

afterEach(() => vi.restoreAllMocks())

it('waits for auth and avoids requesting private data for Guest and denied states', async () => {
  const request = vi.spyOn(globalThis, 'fetch')
  const guest: AuthContextValue = { ...signedIn, session: null, can: () => false }
  const holder = open('/samples?province=Bangkok', { ...guest, initializing: true })
  expect(screen.getByRole('status')).toHaveTextContent('Loading')

  holder.rerender(
    <MemoryRouter initialEntries={['/samples?province=Bangkok']}>
      <LocaleProvider>
        <AuthContext value={guest}>
          <AppRoutes />
        </AuthContext>
      </LocaleProvider>
    </MemoryRouter>,
  )
  const main = within(screen.getByRole('main'))
  expect(main.getByRole('heading', { name: 'Sign in to view samples' })).toBeVisible()
  await userEvent.click(main.getByRole('button', { name: 'Sign in' }))
  expect(screen.getByRole('dialog')).toBeVisible()

  holder.rerender(
    <MemoryRouter initialEntries={['/samples?province=Bangkok']}>
      <LocaleProvider>
        <AuthContext value={{ ...signedIn, session: signedIn.session ? { ...signedIn.session, permissions: [] } : null, can: () => false }}>
          <AppRoutes />
        </AuthContext>
      </LocaleProvider>
    </MemoryRouter>,
  )
  expect(main.getByRole('heading', { name: 'You do not have permission to view samples.' })).toBeVisible()
  expect(screen.queryByRole('link', { name: 'Samples' })).not.toBeInTheDocument()
  expect(request).not.toHaveBeenCalled()
})

it('loads /samples directly from session scope without /auth/me, moves focus across routes, and navigates back to home via SPA', async () => {
  const scrollIntoView = vi.fn()
  Element.prototype.scrollIntoView = scrollIntoView
  class FakeObserver {
    observe() {}
    disconnect() {}
    unobserve() {}
  }
  vi.stubGlobal('IntersectionObserver', FakeObserver)

  const sampleRow = {
    sample_id: 'A+B', sub_type: 'Rice', region: 'Central', province: 'Bangkok', district: 'Chatuchak',
    collection_date: null, status: 'completed', tested_toxin_count: 0, positive_toxin_count: 0,
    received_at: '2026-05-01T00:00:00Z', screening_result: null, additional_info: null, mycotoxin_results: [],
  }
  const request = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ data: [sampleRow], total: 1, page: 1, page_size: 25 }))
    .mockResolvedValueOnce(Response.json(sampleRow))
    .mockResolvedValueOnce(Response.json({ data: [sampleRow], total: 1, page: 1, page_size: 25 }))

  open('/samples', signedIn)
  expect(await screen.findByRole('link', { name: 'A+B' })).toBeVisible()
  const nav = within(screen.getByRole('navigation', { name: 'Main navigation' }))
  expect(nav.getByRole('link', { name: 'Samples' })).toHaveAttribute('aria-current', 'page')
  expect(screen.getByRole('main')).toHaveFocus()
  expect(request.mock.calls.map(([path]) => path)).toEqual(['/api/v1/samples'])

  // Blur main, navigate to detail, and verify focus returns to main on route change
  const detailLink = screen.getByRole('link', { name: 'A+B' })
  detailLink.focus()
  expect(screen.getByRole('main')).not.toHaveFocus()
  await userEvent.click(detailLink)
  expect(await screen.findByText('No test results have been recorded.')).toBeVisible()
  expect(screen.getByRole('main')).toHaveFocus()
  expect(request.mock.calls.map(([path]) => path)).toEqual(['/api/v1/samples', '/api/v1/sample-details?sample_id=A%2BB'])

  // Clicking Overview from /samples navigates to /#highlights via SPA without reload and scrolls section into view
  await userEvent.click(nav.getByRole('link', { name: 'Overview' }))
  expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Unleash Global Food Security')
  expect(screen.getByRole('banner')).toBeInTheDocument()
  expect(scrollIntoView).toHaveBeenCalledOnce()

  // Navigate to /samples and return to /#main-content resets hero visibility to hide header over HeroBanner
  await userEvent.click(within(screen.getByRole('navigation', { name: 'Main navigation' })).getByRole('link', { name: 'Samples' }))
  expect(await screen.findByRole('link', { name: 'A+B' })).toBeVisible()
  await userEvent.click(within(screen.getByRole('navigation', { name: 'Main navigation' })).getByRole('link', { name: 'Home' }))
  expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Unleash Global Food Security')
  expect(screen.queryByRole('banner')).not.toBeInTheDocument()
})

it('lets an expired account reopen the sign-in dialog for the same route on 401', async () => {
  const forget = vi.fn()
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ code: 'INVALID_TOKEN' }, { status: 401 }))
  open('/samples/detail?sample_id=A%2BB', { ...signedIn, forgetSession: forget })
  const alert = await screen.findByRole('alert')
  await userEvent.click(within(alert).getByRole('button', { name: 'Sign in' }))
  expect(forget).toHaveBeenCalledOnce()
  expect(screen.getByRole('dialog')).toBeVisible()
})

it('shows a localized shell around an unknown route', () => {
  open('/unknown', signedIn)
  expect(screen.getByRole('heading', { name: 'Page not found' })).toBeVisible()
  expect(within(screen.getByRole('main')).getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/')
})

it('cancels list fetches when the route is unmounted', async () => {
  let captured: AbortSignal | null | undefined
  const request = vi.spyOn(globalThis, 'fetch').mockImplementationOnce((_input, init) => {
    captured = init?.signal
    return new Promise(() => {})
  })
  const rendered = open('/samples', signedIn)
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1))
  act(() => rendered.unmount())
  expect(captured?.aborted).toBe(true)
})
