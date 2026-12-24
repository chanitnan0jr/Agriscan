import { useCallback, useEffect, useState } from 'react'
import { getAccount, type Account } from './accountApi'

export type AccountState =
  | { readonly status: 'loading' }
  | { readonly status: 'error'; readonly error: unknown }
  | { readonly status: 'ready'; readonly account: Account }

/**
 * Loads GET /auth/account for the page. A new token (after a password change) loads it again without blanking the page; if that
 * reload fails, the copy already on screen (and whatever the forms say about it) stays. `patchAccount` changes only what a save is known to have changed.
 */
export function useAccount(token: string): {
  readonly state: AccountState
  readonly retry: () => void
  readonly patchAccount: (patch: Partial<Account>) => void
} {
  const [state, setState] = useState<AccountState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    getAccount(token, controller.signal)
      .then((account) => setState({ status: 'ready', account }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setState((previous) => (previous.status === 'ready' ? previous : { status: 'error', error }))
      })
    return () => controller.abort()
  }, [token, attempt])

  const retry = useCallback(() => {
    setState({ status: 'loading' })
    setAttempt((count) => count + 1)
  }, [])
  const patchAccount = useCallback((patch: Partial<Account>) => {
    setState((previous) => (previous.status === 'ready' ? { status: 'ready', account: { ...previous.account, ...patch } } : previous))
  }, [])
  return { state, retry, patchAccount }
}
