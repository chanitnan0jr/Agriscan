import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useOutletContext } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { AuthContext, type AuthContextValue } from '../auth/auth'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { ADD_SAMPLE_ACTION, EDIT_SAMPLE_ACTION, SamplesBoundary, VIEW_SAMPLES_ACTION, type SamplesOutletContext } from './SamplesBoundary'

function ContextProbe() {
  const { token, scope, signInAgain, canExport, canAddSample, editScope, canDelete, canAdvanceProcess, canReverseProcess, userId } = useOutletContext<SamplesOutletContext>()
  return (
    <div>
      <span data-testid="writes">{[canAddSample, editScope, canDelete, canAdvanceProcess, canReverseProcess, userId].join('|')}</span>
      <span data-testid="token">{token}</span>
      <span data-testid="scope">{scope}</span>
      {canExport && <span>Export permitted</span>}
      <button type="button" onClick={signInAgain}>re-auth</button>
    </div>
  )
}

function makeAuth(overrides: Partial<AuthContextValue> = {}): AuthContextValue {
  return {
    session: {
      accessToken: 'access-1',
      expiresIn: 900,
      user: { id: 10, email: 'a@example.invalid', name: 'Researcher A', role: 'researcher', must_change_password: false },
      permissions: [{ action: VIEW_SAMPLES_ACTION, data_scope: 'own_samples' }],
    },
    initializing: false,
    restoreFailed: false,
    restoreSession: vi.fn(),
    login: vi.fn(async () => undefined),
    logout: vi.fn(async () => undefined),
    forgetSession: vi.fn(),
    replaceSession: () => undefined, renameUser: () => undefined,
    can: (action) => action === VIEW_SAMPLES_ACTION,
    ...overrides,
  }
}

function renderBoundary(auth: AuthContextValue, onOpenSignIn = vi.fn()) {
  return {
    onOpenSignIn,
    ...render(
      <MemoryRouter initialEntries={['/samples']}>
        <LocaleProvider>
          <AuthContext value={auth}>
            <Routes>
              <Route path="/samples" element={<SamplesBoundary onOpenSignIn={onOpenSignIn} />}>
                <Route index element={<ContextProbe />} />
              </Route>
            </Routes>
          </AuthContext>
        </LocaleProvider>
      </MemoryRouter>,
    ),
  }
}

describe('SamplesBoundary', () => {
  it('shows loading while auth is initializing and prompts guests to sign in', async () => {
    const user = userEvent.setup()
    const onOpenSignIn = vi.fn()
    const { rerender } = renderBoundary(makeAuth({ session: null, initializing: true }), onOpenSignIn)
    expect(screen.getByRole('status')).toHaveTextContent('Loading…')

    rerender(
      <MemoryRouter initialEntries={['/samples']}>
        <LocaleProvider>
          <AuthContext value={makeAuth({ session: null, initializing: false })}>
            <Routes>
              <Route path="/samples" element={<SamplesBoundary onOpenSignIn={onOpenSignIn} />}>
                <Route index element={<ContextProbe />} />
              </Route>
            </Routes>
          </AuthContext>
        </LocaleProvider>
      </MemoryRouter>,
    )

    expect(screen.getByRole('heading', { name: 'Sign in to view samples' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(onOpenSignIn).toHaveBeenCalledOnce()
  })

  it('says the server cannot be reached when restore failed, and asks once more', async () => {
    const user = userEvent.setup()
    const restoreSession = vi.fn()
    renderBoundary(makeAuth({ session: null, restoreFailed: true, restoreSession }))
    expect(screen.getByRole('heading', { name: 'The server cannot be reached for the moment.' })).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Sign in to view samples' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(restoreSession).toHaveBeenCalledOnce()
  })

  it.each([
    ['no permissions', []],
    ['unrelated action only', [{ action: 'sample:export_records', data_scope: 'own_samples' }]],
    ['invalid scope', [{ action: VIEW_SAMPLES_ACTION, data_scope: 'public' }]],
  ])('renders access denied for %s', (_label, permissions) => {
    const base = makeAuth()
    renderBoundary(makeAuth({
      session: base.session ? { ...base.session, permissions } : null,
      can: () => false,
    }))
    expect(screen.getByRole('heading', { name: 'You do not have permission to view samples.' })).toBeVisible()
    expect(screen.queryByTestId('scope')).not.toBeInTheDocument()
  })

  it.each(['own_samples', 'lab_all_samples'] as const)(
    'provides %s outlet context and wires signInAgain to forgetSession + onOpenSignIn',
    async (scope) => {
      const user = userEvent.setup()
      const forgetSession = vi.fn()
      const base = makeAuth()
      const { onOpenSignIn } = renderBoundary(
        makeAuth({
          forgetSession,
          session: base.session
            ? {
                ...base.session,
                permissions: [
                  { action: 'sample:export_records', data_scope: scope },
                  { action: VIEW_SAMPLES_ACTION, data_scope: scope },
                ],
              }
            : null,
        }),
      )

      const container = within(document.body)
      expect(container.getByTestId('token')).toHaveTextContent('access-1')
      expect(container.getByTestId('scope')).toHaveTextContent(scope)
      expect(container.getByText('Export permitted')).toBeVisible()

      await user.click(screen.getByRole('button', { name: 're-auth' }))
      expect(forgetSession).toHaveBeenCalledOnce()
      expect(onOpenSignIn).toHaveBeenCalledOnce()
    },
  )

  it.each([
    { label: 'no export permission', extra: [] },
    { label: 'invalid export scope', extra: [{ action: 'sample:export_records', data_scope: 'public' }] },
  ])('keeps export off with $label', ({ extra }) => {
    const base = makeAuth()
    if (!base.session) throw new Error('Expected a test session')
    renderBoundary(makeAuth({ session: { ...base.session, permissions: [...base.session.permissions, ...extra] } }))
    expect(screen.getByTestId('scope')).toHaveTextContent('own_samples')
    expect(screen.queryByText('Export permitted')).not.toBeInTheDocument()
  })

  it('exposes the sample write permissions and the user id to pages', () => {
    const base = makeAuth()
    if (!base.session) throw new Error('Expected a test session')
    const grant = (action: string, scope: string) => ({ action, data_scope: scope })
    const view = grant(VIEW_SAMPLES_ACTION, 'own_samples')
    const cases = [
      { permissions: [view], expected: 'false||false|false|false|10' },
      { permissions: [view, grant(ADD_SAMPLE_ACTION, 'own_samples'), grant(EDIT_SAMPLE_ACTION, 'own_samples')], expected: 'true|own_samples|false|false|false|10' },
      { permissions: [view, grant(EDIT_SAMPLE_ACTION, 'lab_all_samples'), grant('sample:delete', 'lab_all_samples'), grant('sample:advance_process', 'lab_all_samples'), grant('sample:reverse_process', 'lab_all_samples')], expected: 'false|lab_all_samples|true|true|true|10' },
      { permissions: [view, grant('sample:advance_process', 'public')], expected: 'false||false|false|false|10' },
      { permissions: [view, grant('sample:reverse_process', 'public')], expected: 'false||false|false|false|10' },
      { permissions: [view, grant(EDIT_SAMPLE_ACTION, 'public')], expected: 'false||false|false|false|10' },
    ]
    for (const { permissions, expected } of cases) {
      const { unmount } = renderBoundary(makeAuth({ session: { ...base.session, permissions } }))
      expect(screen.getByTestId('writes')).toHaveTextContent(expected)
      unmount()
    }
  })

  it.each([
    [ADD_SAMPLE_ACTION, 'Sign in to add samples', 'You do not have permission to add samples.'],
    [EDIT_SAMPLE_ACTION, 'Sign in to edit samples', 'You do not have permission to edit samples.'],
  ] as const)('guards %s with its own sign-in and denied pages, scoped to that action', (action, signIn, denied) => {
    const base = makeAuth()
    if (!base.session) throw new Error('Expected a test session')
    const guarded = (auth: AuthContextValue) => (
      <MemoryRouter initialEntries={['/samples/x']}>
        <LocaleProvider>
          <AuthContext value={auth}>
            <Routes>
              <Route path="/samples/x" element={<SamplesBoundary action={action} onOpenSignIn={vi.fn()} />}>
                <Route index element={<ContextProbe />} />
              </Route>
            </Routes>
          </AuthContext>
        </LocaleProvider>
      </MemoryRouter>
    )
    const guest = render(guarded(makeAuth({ session: null })))
    expect(screen.getByRole('heading', { name: signIn })).toBeVisible()
    guest.unmount()
    const viewOnly = render(guarded(base))
    expect(screen.getByRole('heading', { name: denied })).toBeVisible()
    viewOnly.unmount()
    render(guarded(makeAuth({ session: { ...base.session, permissions: [{ action, data_scope: 'own_samples' }] } })))
    expect(screen.getByTestId('scope')).toHaveTextContent('own_samples')
  })
})
