import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth, type AuthSession } from '../auth/auth'
import type { ConfirmTarget } from './UserConfirmDialog'
import type { UserSaved } from './UserFormDialog'
import { deleteUser, getUser, resetUserPassword, updateUser, type ManagedUser, type TemporaryPassword } from './usersApi'
import { classifyUserError } from './usersWrite'
import type { RowAction } from './UsersTable'

type FormDialog = { readonly user: ManagedUser | null; readonly nonce: number }
/** Held in memory only, and only while its dialog is open. */
type Secret = { readonly kind: 'created' | 'reset'; readonly name: string; readonly password: string; readonly expiresAt: string }
type NoticeKey = 'noticeSaved' | 'noticeDeactivated' | 'noticeReactivated' | 'noticeDeleted' | 'noticeCreated' | 'noticeReset'
type Outcome = { readonly secret: TemporaryPassword } | { readonly notice: NoticeKey }
/** Kept as keys and errors, not text, so switching language retranslates what is on screen. */
type Notice = { readonly key: NoticeKey | 'missing'; readonly name: string }

function secretOf(kind: Secret['kind'], result: TemporaryPassword): Secret {
  return { kind, name: result.user.name, password: result.temporary_password, expiresAt: result.temporary_password_expires_at }
}

/** Sends the request behind a confirmation. A reset hands back the new temporary password; the rest only a notice. */
async function runConfirmed({ kind, user }: ConfirmTarget, token: string): Promise<Outcome> {
  switch (kind) {
    case 'reset': return { secret: await resetUserPassword(user.id, token) }
    case 'delete':
      await deleteUser(user.id, token)
      return { notice: 'noticeDeleted' }
    default:
      await updateUser(user.id, { updated_at: user.updated_at, is_active: kind === 'reactivate' }, token)
      return { notice: kind === 'reactivate' ? 'noticeReactivated' : 'noticeDeactivated' }
  }
}

function useListNotice() {
  const client = useQueryClient()
  const [notice, setNotice] = useState<Notice | null>(null)
  const noticeRef = useRef<HTMLOutputElement>(null)

  // The closing dialog hands focus back to the opener; when that row is gone, the notice is what changed.
  useEffect(() => {
    if (notice) noticeRef.current?.focus()
  }, [notice])

  const refreshList = () => { void client.invalidateQueries({ queryKey: ['users'] }) }
  const announce = (key: Notice['key'], name: string) => {
    setNotice({ key, name })
    refreshList()
  }
  return { notice, noticeRef, clearNotice: () => setNotice(null), announce, refreshList }
}

type Shared = {
  token: string
  onSignIn: () => void
  list: ReturnType<typeof useListNotice>
}

function useConfirmation({ token, onSignIn, list, onSecret }: Shared & { onSecret: (secret: Secret) => void }) {
  const [target, setTarget] = useState<ConfirmTarget | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<{ readonly error: unknown } | null>(null)

  function ask(next: ConfirmTarget) {
    setError(null)
    setTarget(next)
  }

  function failed(problem: unknown) {
    const { kind } = classifyUserError(problem)
    if (kind === 'expired') {
      setTarget(null)
      onSignIn()
      return
    }
    // These say the row on screen is out of date (changed, gone, or no longer deletable).
    if (kind === 'conflict' || kind === 'missing' || kind === 'rule') list.refreshList()
    setError({ error: problem })
  }

  async function run() {
    if (!target) return
    setPending(true)
    setError(null)
    try {
      const outcome = await runConfirmed(target, token)
      setTarget(null)
      if ('secret' in outcome) onSecret(secretOf('reset', outcome.secret))
      list.announce('secret' in outcome ? 'noticeReset' : outcome.notice, target.user.name)
    } catch (problem) {
      failed(problem)
    } finally {
      setPending(false)
    }
  }

  return {
    target, pending, error, ask, run,
    cancel: () => setTarget(null),
    closeAndRefresh: () => {
      setTarget(null)
      list.refreshList()
    },
  }
}

function useUserForm({ token, onSignIn, list, selfId, onSecret }: Shared & { selfId: number; onSecret: (secret: Secret) => void }) {
  const { renameUser } = useAuth()
  const [form, setForm] = useState<FormDialog | null>(null)

  function open(user: ManagedUser | null) {
    list.clearNotice()
    setForm((previous) => ({ user, nonce: (previous?.nonce ?? 0) + 1 }))
  }

  function saved(outcome: UserSaved) {
    setForm(null)
    if (outcome.kind === 'created') {
      onSecret(secretOf('created', outcome.result))
      list.announce('noticeCreated', outcome.result.user.name)
      return
    }
    if (outcome.user.id === selfId) renameUser(selfId, outcome.user.name)
    list.announce('noticeSaved', outcome.user.name)
  }

  /**
   * Restarts the form from the latest copy of one user, whatever the list currently shows. Other failures are thrown so the form,
   * which keeps what was typed, can say them.
   */
  async function reloadLatest({ id, name }: ManagedUser) {
    try {
      open(await getUser(id, token))
      list.refreshList()
    } catch (error) {
      if (classifyUserError(error).kind !== 'missing') throw error
      setForm(null)
      list.announce('missing', name)
    }
  }

  return {
    form, open, saved, reloadLatest,
    close: () => setForm(null),
    signIn: () => {
      setForm(null)
      onSignIn()
    },
  }
}

/** Everything behind the list's buttons: the create/edit form, the confirmations, the one-time password and the result notice. */
export function useUserActions(session: AuthSession, onSignIn: () => void) {
  const token = session.accessToken
  const list = useListNotice()
  const [secret, setSecret] = useState<Secret | null>(null)
  const form = useUserForm({ token, onSignIn, list, selfId: session.user.id, onSecret: setSecret })
  const confirm = useConfirmation({ token, onSignIn, list, onSecret: setSecret })

  function choose(action: RowAction, user: ManagedUser) {
    if (action === 'edit') {
      form.open(user)
      return
    }
    list.clearNotice()
    confirm.ask({ kind: action, user })
  }

  return {
    form, confirm, choose, secret,
    dropSecret: () => setSecret(null),
    notice: list.notice,
    noticeRef: list.noticeRef,
  }
}
