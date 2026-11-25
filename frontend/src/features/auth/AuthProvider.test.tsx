import { StrictMode } from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAuth } from './auth'
import { AuthProvider } from './AuthProvider'

const sampleSession = {
  access_token: 'access-1',
  expires_in: 900,
  user: { id: 1, email: 'researcher@tu.ac.th', name: 'Nida', role: 'researcher' },
  permissions: [
    { action: 'sample:view_list_detail', data_scope: 'own_samples' },
    { action: 'dashboard:view_internal', data_scope: 'own_samples' },
  ],
}

function Harness() {
  const { session, initializing, login, logout, can, forgetSession } = useAuth()
  return (
    <div>
      <span data-testid="init">{String(initializing)}</span>
      <span data-testid="user">{session ? session.user.name : 'guest'}</span>
      <span data-testid="can-view">{String(can('sample:view_list_detail'))}</span>
      <span data-testid="can-admin">{String(can('user:manage'))}</span>
      <button type="button" onClick={() => void login('researcher@tu.ac.th', 'secret').catch(() => undefined)}>
        do-login
      </button>
      <button type="button" onClick={forgetSession}>forget-session</button>
      <button type="button" onClick={() => void logout().catch(() => undefined)}>
        do-logout
      </button>
    </div>
  )
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('AuthProvider', () => {
  it('starts initializing=true, restores session via POST /api/v1/auth/refresh, and evaluates can(action)', async () => {
    let resolveRefresh!: (value: Response) => void
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveRefresh = resolve
        }),
    )

    render(
      <AuthProvider>
        <Harness />
      </AuthProvider>,
    )

    expect(screen.getByTestId('init')).toHaveTextContent('true')
    resolveRefresh(new Response(JSON.stringify(sampleSession), { status: 200 }))

    await waitFor(() => expect(screen.getByTestId('init')).toHaveTextContent('false'))
    expect(screen.getByTestId('user')).toHaveTextContent('Nida')
    expect(screen.getByTestId('can-view')).toHaveTextContent('true')
    expect(screen.getByTestId('can-admin')).toHaveTextContent('false')
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/auth/refresh', expect.objectContaining({ method: 'POST' }))
  })

  it('stays guest when refresh returns 401 and supports login + authenticated logout', async () => {
    const user = userEvent.setup()
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 'MISSING_TOKEN' }), { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(sampleSession), { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))

    render(
      <AuthProvider>
        <Harness />
      </AuthProvider>,
    )

    await waitFor(() => expect(screen.getByTestId('init')).toHaveTextContent('false'))
    expect(screen.getByTestId('user')).toHaveTextContent('guest')
    expect(screen.getByTestId('can-view')).toHaveTextContent('false')

    await user.click(screen.getByRole('button', { name: 'do-login' }))
    await waitFor(() => expect(screen.getByTestId('user')).toHaveTextContent('Nida'))
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      '/api/v1/auth/login',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ email: 'researcher@tu.ac.th', password: 'secret' }),
      }),
    )

    await user.click(screen.getByRole('button', { name: 'do-logout' }))
    await waitFor(() => expect(screen.getByTestId('user')).toHaveTextContent('guest'))
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      '/api/v1/auth/logout',
      expect.objectContaining({
        method: 'POST',
        headers: { Authorization: 'Bearer access-1' },
      }),
    )
  })

  it('allows logout when already signed out without Authorization header', async () => {
    const user = userEvent.setup()
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))

    render(
      <AuthProvider>
        <Harness />
      </AuthProvider>,
    )

    await waitFor(() => expect(screen.getByTestId('init')).toHaveTextContent('false'))
    await user.click(screen.getByRole('button', { name: 'do-logout' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    const [, logoutInit] = fetchMock.mock.calls[1] ?? []
    expect(logoutInit?.method).toBe('POST')
    expect(logoutInit?.headers).toEqual({})
  })

  it('throws when login returns malformed session payload', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ user: {} }), { status: 200 }))

    let capturedError: unknown = null
    function ErrorProbe() {
      const { login } = useAuth()
      return (
        <button
          type="button"
          onClick={() => {
            void login('a@b.com', 'pw').catch((err: unknown) => {
              capturedError = err
            })
          }}
        >
          try-login
        </button>
      )
    }

    const user = userEvent.setup()
    render(
      <AuthProvider>
        <ErrorProbe />
      </AuthProvider>,
    )

    await user.click(screen.getByRole('button', { name: 'try-login' }))
    await waitFor(() => expect(capturedError).toEqual(new Error('Invalid session response')))
  })

  it('aborts pending refresh request cleanly when unmounted before completion (both resolve and reject paths)', async () => {
    let resolveFetch!: (value: Response) => void
    let capturedSignal: AbortSignal | null | undefined
    vi.spyOn(globalThis, 'fetch').mockImplementationOnce((_url, init) => {
      capturedSignal = init?.signal
      return new Promise<Response>((resolve) => {
        resolveFetch = resolve
      })
    })

    const first = render(
      <AuthProvider>
        <div>child</div>
      </AuthProvider>,
    )
    first.unmount()
    expect(capturedSignal?.aborted).toBe(true)
    resolveFetch(new Response(JSON.stringify(sampleSession), { status: 200 }))

    let rejectFetch!: (reason: unknown) => void
    vi.spyOn(globalThis, 'fetch').mockImplementationOnce(
      () =>
        new Promise<Response>((_resolve, reject) => {
          rejectFetch = reject
        }),
    )

    const second = render(
      <AuthProvider>
        <div>child</div>
      </AuthProvider>,
    )
    second.unmount()
    rejectFetch(new DOMException('aborted', 'AbortError'))
    await Promise.resolve()
  })

  it('does not let a slow initial refresh overwrite a session created by login()', async () => {
    const user = userEvent.setup()
    let resolveRefresh!: (value: Response) => void
    vi.spyOn(globalThis, 'fetch')
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveRefresh = resolve
          }),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify(sampleSession), { status: 200 }))

    render(
      <AuthProvider>
        <Harness />
      </AuthProvider>,
    )

    await user.click(screen.getByRole('button', { name: 'do-login' }))
    await waitFor(() => expect(screen.getByTestId('user')).toHaveTextContent('Nida'))

    // Late boot refresh resolving with empty/invalid payload must not wipe out active login session
    resolveRefresh(new Response(JSON.stringify({}), { status: 200 }))
    await waitFor(() => expect(screen.getByTestId('init')).toHaveTextContent('false'))
    expect(screen.getByTestId('user')).toHaveTextContent('Nida')
  })

  it('ignores a response from an aborted Strict Mode refresh while the current one is pending', async () => {
    const pending: { signal: AbortSignal | null | undefined; resolve: (response: Response) => void }[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => new Promise<Response>((resolve) => {
      pending.push({ signal: init?.signal, resolve })
    }))

    render(<StrictMode><AuthProvider><Harness /></AuthProvider></StrictMode>)
    expect(pending).toHaveLength(2)
    const [aborted, current] = pending
    if (!aborted || !current) throw new Error('Expected two refresh requests')
    expect(aborted.signal?.aborted).toBe(true)
    expect(current.signal?.aborted).toBe(false)

    await act(async () => { aborted.resolve(Response.json(sampleSession)) })
    expect(screen.getByTestId('init')).toHaveTextContent('true')
    expect(screen.getByTestId('user')).toHaveTextContent('guest')

    await act(async () => { current.resolve(Response.json({ ...sampleSession, user: { ...sampleSession.user, name: 'Current session' } })) })
    expect(screen.getByTestId('init')).toHaveTextContent('false')
    expect(screen.getByTestId('user')).toHaveTextContent('Current session')
  })

  it('clears local permissions when a protected request requires sign-in again', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(sampleSession))
    render(<AuthProvider><Harness /></AuthProvider>)
    await waitFor(() => expect(screen.getByTestId('user')).toHaveTextContent('Nida'))
    await userEvent.click(screen.getByRole('button', { name: 'forget-session' }))
    expect(screen.getByTestId('user')).toHaveTextContent('guest')
    expect(screen.getByTestId('can-view')).toHaveTextContent('false')
  })
})
