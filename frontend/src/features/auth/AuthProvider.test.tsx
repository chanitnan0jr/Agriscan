import { StrictMode, useEffect, useState } from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_TIMEOUT_MS, apiRequest } from '../../shared/api/client'
import { useAuth } from './auth'
import { AuthProvider } from './AuthProvider'

const sampleSession = {
  access_token: 'access-1',
  expires_in: 900,
  user: { id: 1, email: 'researcher@tu.ac.th', name: 'Nida', role: 'researcher', must_change_password: false },
  permissions: [
    { action: 'sample:view_list_detail', data_scope: 'own_samples' },
    { action: 'dashboard:view_internal', data_scope: 'own_samples' },
  ],
}

function Harness() {
  const { session, initializing, restoreFailed, restoreSession, login, logout, can, forgetSession } = useAuth()
  return (
    <div>
      <span data-testid="init">{String(initializing)}</span>
      <span data-testid="restore-failed">{String(restoreFailed)}</span>
      <span data-testid="user">{session ? session.user.name : 'guest'}</span>
      <span data-testid="can-view">{String(can('sample:view_list_detail'))}</span>
      <span data-testid="can-admin">{String(can('user:manage'))}</span>
      <button type="button" onClick={() => void login('researcher@tu.ac.th', 'secret').catch(() => undefined)}>
        do-login
      </button>
      <button type="button" onClick={() => restoreSession()}>try-again</button>
      <button type="button" onClick={forgetSession}>forget-session</button>
      <button type="button" onClick={() => void logout().catch(() => undefined)}>
        do-logout
      </button>
      <button type="button" onClick={() => void logout(true).catch(() => undefined)}>do-logout-all</button>
    </div>
  )
}

function hangUntilAbort(init?: RequestInit) {
  return new Promise<Response>((_resolve, reject) => {
    const signal = init?.signal
    if (!signal) return
    if (signal.aborted) {
      reject(signal.reason ?? new DOMException('aborted', 'AbortError'))
      return
    }
    signal.addEventListener('abort', () => {
      reject(signal.reason ?? new DOMException('aborted', 'AbortError'))
    })
  })
}

afterEach(() => {
  vi.useRealTimers()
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
    expect(screen.getByTestId('restore-failed')).toHaveTextContent('false')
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
    // The refresh cookie is enough: an access token, which may have expired, would get the sign-out refused.
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      '/api/v1/auth/logout',
      expect.objectContaining({ method: 'POST', headers: {} }),
    )
  })

  it('signs out of every device, and stays signed in when that fails', async () => {
    const user = userEvent.setup()
    const request = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json(sampleSession))
      .mockResolvedValueOnce(Response.json({ code: 'SERVICE_UNAVAILABLE' }, { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    render(<AuthProvider><Harness /></AuthProvider>)
    await waitFor(() => expect(screen.getByTestId('user')).toHaveTextContent('Nida'))
    await user.click(screen.getByRole('button', { name: 'do-logout-all' }))
    expect(screen.getByTestId('user')).toHaveTextContent('Nida')
    await user.click(screen.getByRole('button', { name: 'do-logout-all' }))
    await waitFor(() => expect(screen.getByTestId('user')).toHaveTextContent('guest'))
    expect(request).toHaveBeenCalledTimes(3)
    expect(request).toHaveBeenLastCalledWith('/api/v1/auth/logout-all', expect.objectContaining({ method: 'POST', headers: { Authorization: 'Bearer access-1' } }))
  })

  it('allows logout when already signed out', async () => {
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

  it.each([
    ['503', () => Response.json({ code: 'SERVICE_UNAVAILABLE' }, { status: 503 })],
    ['500', () => Response.json({ code: 'INTERNAL' }, { status: 500 })],
    ['429', () => Response.json({ code: 'RATE_LIMIT_EXCEEDED' }, { status: 429 })],
    ['a network failure', () => { throw new TypeError('network down') }],
  ] as const)('marks restore as failed when the first refresh ends with %s, and asks once more on retry', async (_label, fail) => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockImplementationOnce(async () => fail())

    render(<AuthProvider><Harness /></AuthProvider>)
    await waitFor(() => expect(screen.getByTestId('init')).toHaveTextContent('false'))
    expect(screen.getByTestId('user')).toHaveTextContent('guest')
    expect(screen.getByTestId('restore-failed')).toHaveTextContent('true')

    let finishRetry!: (value: Response) => void
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => { finishRetry = resolve }))
    await user.click(screen.getByRole('button', { name: 'try-again' }))
    expect(screen.getByTestId('init')).toHaveTextContent('true')
    expect(screen.getByTestId('restore-failed')).toHaveTextContent('false')
    await act(async () => { finishRetry(Response.json(sampleSession)) })
    await waitFor(() => expect(screen.getByTestId('user')).toHaveTextContent('Nida'))
    expect(screen.getByTestId('restore-failed')).toHaveTextContent('false')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock).toHaveBeenLastCalledWith('/api/v1/auth/refresh', expect.objectContaining({ method: 'POST' }))
  })

  it('can be asked again after a retry that failed as well', async () => {
    const user = userEvent.setup()
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ code: 'SERVICE_UNAVAILABLE' }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ code: 'SERVICE_UNAVAILABLE' }, { status: 503 }))
      .mockResolvedValueOnce(Response.json(sampleSession))

    render(<AuthProvider><Harness /></AuthProvider>)
    await waitFor(() => expect(screen.getByTestId('restore-failed')).toHaveTextContent('true'))
    await user.click(screen.getByRole('button', { name: 'try-again' }))
    await waitFor(() => expect(screen.getByTestId('init')).toHaveTextContent('false'))
    expect(screen.getByTestId('restore-failed')).toHaveTextContent('true')
    await user.click(screen.getByRole('button', { name: 'try-again' }))
    await waitFor(() => expect(screen.getByTestId('user')).toHaveTextContent('Nida'))
  })

  it('treats a 401 on the retry as no session, not as a failed restore', async () => {
    const user = userEvent.setup()
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ code: 'SERVICE_UNAVAILABLE' }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ code: 'MISSING_TOKEN' }, { status: 401 }))

    render(<AuthProvider><Harness /></AuthProvider>)
    await waitFor(() => expect(screen.getByTestId('restore-failed')).toHaveTextContent('true'))
    await user.click(screen.getByRole('button', { name: 'try-again' }))
    await waitFor(() => expect(screen.getByTestId('init')).toHaveTextContent('false'))
    expect(screen.getByTestId('user')).toHaveTextContent('guest')
    expect(screen.getByTestId('restore-failed')).toHaveTextContent('false')
  })

  it('stays guest without a failed restore when refresh returns 200 without a session', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({}))
    render(<AuthProvider><Harness /></AuthProvider>)
    await waitFor(() => expect(screen.getByTestId('init')).toHaveTextContent('false'))
    expect(screen.getByTestId('user')).toHaveTextContent('guest')
    expect(screen.getByTestId('restore-failed')).toHaveTextContent('false')
  })

  it('ends a refresh that never answers after the same time limit as other requests', async () => {
    vi.useFakeTimers()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => hangUntilAbort(init))
    render(<AuthProvider><Harness /></AuthProvider>)
    expect(screen.getByTestId('init')).toHaveTextContent('true')
    expect(screen.getByTestId('restore-failed')).toHaveTextContent('false')

    await act(async () => { await vi.advanceTimersByTimeAsync(DEFAULT_TIMEOUT_MS - 1) })
    expect(screen.getByTestId('init')).toHaveTextContent('true')
    expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(false)

    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(screen.getByTestId('init')).toHaveTextContent('false')
    expect(screen.getByTestId('restore-failed')).toHaveTextContent('true')
    expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(true)
    expect(fetchMock.mock.calls[0]?.[1]?.signal?.reason).toEqual(expect.objectContaining({ name: 'TimeoutError' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(DEFAULT_TIMEOUT_MS) })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })

  it('lets a successful sign-in end a failed restore', async () => {
    const user = userEvent.setup()
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ code: 'SERVICE_UNAVAILABLE' }, { status: 503 }))
      .mockResolvedValueOnce(Response.json(sampleSession))

    render(<AuthProvider><Harness /></AuthProvider>)
    await waitFor(() => expect(screen.getByTestId('restore-failed')).toHaveTextContent('true'))
    await user.click(screen.getByRole('button', { name: 'do-login' }))
    await waitFor(() => expect(screen.getByTestId('user')).toHaveTextContent('Nida'))
    expect(screen.getByTestId('restore-failed')).toHaveTextContent('false')
  })

  it('counts an answer that stops half way as a failed restore', async () => {
    vi.useFakeTimers()
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => new Response(new ReadableStream({
      start: (body) => { init?.signal?.addEventListener('abort', () => body.error(init.signal?.reason)) },
    })))
    render(<AuthProvider><Harness /></AuthProvider>)
    await act(async () => { await vi.advanceTimersByTimeAsync(DEFAULT_TIMEOUT_MS) })
    expect(screen.getByTestId('init')).toHaveTextContent('false')
    expect(screen.getByTestId('restore-failed')).toHaveTextContent('true')
    vi.useRealTimers()
  })

  it('keeps a sign-in made during a retry when that retry fails afterwards', async () => {
    const user = userEvent.setup()
    let finishRetry!: (value: Response) => void
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ code: 'SERVICE_UNAVAILABLE' }, { status: 503 }))
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { finishRetry = resolve }))
      .mockResolvedValueOnce(Response.json(sampleSession))
    render(<AuthProvider><Harness /></AuthProvider>)
    await waitFor(() => expect(screen.getByTestId('restore-failed')).toHaveTextContent('true'))
    await user.click(screen.getByRole('button', { name: 'try-again' }))
    await user.click(screen.getByRole('button', { name: 'do-login' }))
    await waitFor(() => expect(screen.getByTestId('user')).toHaveTextContent('Nida'))
    expect(screen.getByTestId('init')).toHaveTextContent('false')
    await act(async () => { finishRetry(Response.json({ code: 'SERVICE_UNAVAILABLE' }, { status: 503 })) })
    expect(screen.getByTestId('user')).toHaveTextContent('Nida')
    expect(screen.getByTestId('restore-failed')).toHaveTextContent('false')
  })

  it('does not treat a Strict Mode abort as a failed restore while the current refresh is pending', async () => {
    const pending: { signal: AbortSignal | null | undefined; resolve: (response: Response) => void }[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => new Promise<Response>((resolve) => {
      pending.push({ signal: init?.signal, resolve })
    }))

    render(<StrictMode><AuthProvider><Harness /></AuthProvider></StrictMode>)
    expect(pending).toHaveLength(2)
    const [aborted, current] = pending
    if (!aborted || !current) throw new Error('Expected two refresh requests')
    expect(aborted.signal?.aborted).toBe(true)

    await act(async () => { aborted.resolve(Response.json({ code: 'SERVICE_UNAVAILABLE' }, { status: 503 })) })
    expect(screen.getByTestId('init')).toHaveTextContent('true')
    expect(screen.getByTestId('restore-failed')).toHaveTextContent('false')

    await act(async () => { current.resolve(Response.json(sampleSession)) })
    expect(screen.getByTestId('init')).toHaveTextContent('false')
    expect(screen.getByTestId('user')).toHaveTextContent('Nida')
    expect(screen.getByTestId('restore-failed')).toHaveTextContent('false')
  })
})

function ForcedHarness() {
  const { session, logout, replaceSession, renameUser } = useAuth()
  const user = session?.user
  return (
    <div>
      <p>{user ? `${user.name} ${user.must_change_password ? 'must change' : 'free'}` : 'guest'}</p>
      <button type="button" onClick={() => void apiRequest('/api/v1/samples').catch(() => undefined)}>load</button>
      <button type="button" onClick={() => { if (session) replaceSession({ ...session, user: { ...session.user, name: 'Renamed' } }) }}>rename</button>
      <button type="button" onClick={() => { if (session) replaceSession({ ...session, user: { ...session.user, id: 99, name: 'Someone' } }) }}>other</button>
      <button type="button" onClick={() => void logout()}>out</button>
      <button type="button" onClick={() => renameUser(user?.id ?? 0, 'Kit')}>name only</button>
      <button type="button" onClick={() => renameUser(99, 'Someone')}>name another</button>
    </div>
  )
}

describe('AuthProvider accounts', () => {
  it('flags the session when any request answers PASSWORD_CHANGE_REQUIRED, and only for that code', async () => {
    const user = userEvent.setup()
    const request = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json(sampleSession))
      .mockResolvedValueOnce(Response.json({ code: 'SCOPE_FORBIDDEN' }, { status: 403 }))
      .mockImplementation(async () => Response.json({ code: 'PASSWORD_CHANGE_REQUIRED' }, { status: 403 }))
    render(<AuthProvider><ForcedHarness /></AuthProvider>)
    expect(await screen.findByText('Nida free')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'load' }))
    expect(screen.getByText('Nida free')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'load' }))
    expect(await screen.findByText('Nida must change')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'load' }))
    expect(screen.getByText('Nida must change')).toBeVisible()
    expect(request).toHaveBeenCalledTimes(4)
  })

  it('stays guest when a guest request is told to change the password', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ code: 'PASSWORD_CHANGE_REQUIRED' }, { status: 403 }))
    render(<AuthProvider><ForcedHarness /></AuthProvider>)
    await userEvent.click(screen.getByRole('button', { name: 'load' }))
    expect(screen.getByText('guest')).toBeVisible()
  })

  it('replaces the session of the same user only, and never signs someone back in', async () => {
    const user = userEvent.setup()
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json(sampleSession))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    render(<AuthProvider><ForcedHarness /></AuthProvider>)
    expect(await screen.findByText('Nida free')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'other' }))
    expect(screen.getByText('Nida free')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'rename' }))
    expect(screen.getByText('Renamed free')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'out' }))
    expect(await screen.findByText('guest')).toBeVisible()
  })
})

it('renames the signed-in user only, keeping the rest of the current session', async () => {
  const user = userEvent.setup()
  const request = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json(sampleSession))
    .mockImplementation(async () => Response.json({}))
  render(<AuthProvider><ForcedHarness /></AuthProvider>)
  expect(await screen.findByText('Nida free')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'name another' }))
  expect(screen.getByText('Nida free')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'name only' }))
  expect(screen.getByText('Kit free')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'out' }))
  expect(request).toHaveBeenLastCalledWith('/api/v1/auth/logout', expect.objectContaining({ headers: {} }))
  // A late answer after sign-out must not sign anyone back in.
  await user.click(screen.getByRole('button', { name: 'name only' }))
  expect(screen.getByText('guest')).toBeVisible()
})

describe('AuthProvider access-token renewal', () => {
  const other = { ...sampleSession, access_token: 'access-2' }

  function Requester({ onSignedIn, onLoadError }: { onSignedIn: () => void; onLoadError: (error: unknown) => void }) {
    const { session, login, logout } = useAuth()
    const [first, setFirst] = useState('')
    if (session && !first) setFirst(session.accessToken)
    useEffect(() => { if (session) onSignedIn() }, [session, onSignedIn])
    const load = (accessToken: string) => void apiRequest('/api/v1/samples', { accessToken }).catch(onLoadError)
    return (
      <div>
        <p>{session ? `${session.user.name} ${session.accessToken}` : 'guest'}</p>
        <button type="button" onClick={() => { load(session?.accessToken ?? ''); load(session?.accessToken ?? '') }}>load twice</button>
        <button type="button" onClick={() => load(first)}>load with the first token</button>
        <button type="button" onClick={() => void logout(true).catch(() => undefined)}>sign out everywhere</button>
        <button type="button" onClick={() => void logout().then(() => login('somchai@tu.ac.th', 'password'))}>switch account</button>
      </div>
    )
  }

  /** Signs in from the refresh cookie, then answers each later refresh with the next entry of `refreshes`. */
  async function signedIn(...refreshes: (() => Response)[]) {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1_000_000)
    const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async (path) => {
      if (path === '/api/v1/auth/logout-all') return new Response(null, { status: 204 })
      if (path === '/api/v1/auth/login') return Response.json({ ...other, access_token: 'access-b', user: { ...other.user, id: 2, name: 'Somchai' } })
      if (path !== '/api/v1/auth/refresh') return Response.json({})
      return refreshes.shift()?.() ?? new Response(null, { status: 401 })
    })
    refreshes.unshift(() => Response.json(sampleSession))
    const effectsRan = vi.fn()
    const errors: unknown[] = []
    render(<AuthProvider><Requester onSignedIn={effectsRan} onLoadError={(error) => { errors.push(error) }} /></AuthProvider>)
    // Effects of one commit run together: once the child's has run, the provider has read the clock.
    await waitFor(() => expect(effectsRan).toHaveBeenCalled())
    expect(screen.getByText('Nida access-1')).toBeVisible()
    const sent = () => request.mock.calls.map(([path, init]) =>
      `${String(path)} ${(init?.headers as Record<string, string> | undefined)?.['Authorization'] ?? '-'}`).slice(1)
    return { user: userEvent.setup(), sent, errors, expire: () => clock.mockReturnValue(1_000_000 + 871_000) }
  }

  it('sends the token as it is while it is still good', async () => {
    const { user, sent } = await signedIn()
    await user.click(screen.getByRole('button', { name: 'load twice' }))
    expect(sent()).toEqual(['/api/v1/samples Bearer access-1', '/api/v1/samples Bearer access-1'])
  })

  it('renews an expired token once for requests made together, and swaps in the new one for late callers', async () => {
    const { user, sent, expire } = await signedIn(() => Response.json(other))
    expire()
    await user.click(screen.getByRole('button', { name: 'load twice' }))
    expect(await screen.findByText('Nida access-2')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'load with the first token' }))
    expect(sent()).toEqual([
      '/api/v1/auth/refresh -', '/api/v1/samples Bearer access-2', '/api/v1/samples Bearer access-2', '/api/v1/samples Bearer access-2',
    ])
  })

  it('never takes over the session of another account that signed in in a second tab', async () => {
    const { user, sent, expire } = await signedIn(() => Response.json({ ...other, user: { ...other.user, id: 2, name: 'Somchai' } }))
    expire()
    await user.click(screen.getByRole('button', { name: 'load twice' }))
    expect(screen.getByText('Nida access-1')).toBeVisible()
    expect(sent()).toEqual(['/api/v1/auth/refresh -', '/api/v1/samples Bearer access-1', '/api/v1/samples Bearer access-1'])
  })

  it('renews again once the cookie belongs to the signed-in account again', async () => {
    const { user, sent, expire } = await signedIn(
      () => Response.json({ ...other, user: { ...other.user, id: 2, name: 'Somchai' } }), () => Response.json(other))
    expire()
    await user.click(screen.getByRole('button', { name: 'load twice' }))
    expect(screen.getByText('Nida access-1')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'load twice' }))
    expect(await screen.findByText('Nida access-2')).toBeVisible()
    expect(sent().slice(3)).toEqual(['/api/v1/auth/refresh -', '/api/v1/samples Bearer access-2', '/api/v1/samples Bearer access-2'])
  })

  it('never sends a request of the account signed in before as the one signed in now', async () => {
    const { user, sent, expire } = await signedIn()
    await user.click(screen.getByRole('button', { name: 'switch account' }))
    expect(await screen.findByText('Somchai access-b')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'load with the first token' }))
    expect(sent().at(-1)).toBe('/api/v1/samples Bearer access-1')
    expire()
    await user.click(screen.getByRole('button', { name: 'load with the first token' }))
    expect(sent().slice(-2)).toEqual(['/api/v1/samples Bearer access-1', '/api/v1/samples Bearer access-1'])
  })

  it('leaves the answer to the server when the renewal answers 401, and tries again next time', async () => {
    const { user, sent, expire, errors } = await signedIn(
      () => Response.json({ code: 'INVALID_TOKEN' }, { status: 401 }), () => Response.json(other))
    expire()
    await user.click(screen.getByRole('button', { name: 'load twice' }))
    await waitFor(() => expect(sent()).toEqual([
      '/api/v1/auth/refresh -', '/api/v1/samples Bearer access-1', '/api/v1/samples Bearer access-1',
    ]))
    expect(screen.getByText('Nida access-1')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'load twice' }))
    expect(await screen.findByText('Nida access-2')).toBeVisible()
    expect(sent()).toEqual([
      '/api/v1/auth/refresh -', '/api/v1/samples Bearer access-1', '/api/v1/samples Bearer access-1',
      '/api/v1/auth/refresh -', '/api/v1/samples Bearer access-2', '/api/v1/samples Bearer access-2',
    ])
    expect(errors).toEqual([])
  })

  it('rejects requests waiting on a 503 renewal without sending them, and renews again next time', async () => {
    const { user, sent, expire, errors } = await signedIn(
      () => Response.json({ code: 'SERVICE_UNAVAILABLE' }, { status: 503 }), () => Response.json(other))
    expire()
    await user.click(screen.getByRole('button', { name: 'load twice' }))
    await waitFor(() => expect(errors).toHaveLength(2))
    expect(errors).toEqual([expect.objectContaining({ status: 503 }), expect.objectContaining({ status: 503 })])
    expect(sent()).toEqual(['/api/v1/auth/refresh -'])
    expect(screen.getByText('Nida access-1')).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'load twice' }))
    expect(await screen.findByText('Nida access-2')).toBeVisible()
    expect(sent()).toEqual([
      '/api/v1/auth/refresh -', '/api/v1/auth/refresh -', '/api/v1/samples Bearer access-2', '/api/v1/samples Bearer access-2',
    ])
  })

  it('rejects requests waiting on a network failure during renewal without sending them, and renews again next time', async () => {
    const { user, sent, expire, errors } = await signedIn(
      () => { throw new TypeError('network down') }, () => Response.json(other))
    expire()
    await user.click(screen.getByRole('button', { name: 'load twice' }))
    await waitFor(() => expect(errors).toHaveLength(2))
    expect(errors).toEqual([expect.objectContaining({ message: 'network down' }), expect.objectContaining({ message: 'network down' })])
    expect(sent()).toEqual(['/api/v1/auth/refresh -'])
    expect(screen.getByText('Nida access-1')).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'load twice' }))
    expect(await screen.findByText('Nida access-2')).toBeVisible()
    expect(sent()).toEqual([
      '/api/v1/auth/refresh -', '/api/v1/auth/refresh -', '/api/v1/samples Bearer access-2', '/api/v1/samples Bearer access-2',
    ])
  })

  it('renews before signing out everywhere, so that an idle tab can still do it', async () => {
    const { user, sent, expire } = await signedIn(() => Response.json(other))
    expire()
    await user.click(screen.getByRole('button', { name: 'sign out everywhere' }))
    expect(await screen.findByText('guest')).toBeVisible()
    expect(sent()).toEqual(['/api/v1/auth/refresh -', '/api/v1/auth/logout-all Bearer access-2'])
  })
})
