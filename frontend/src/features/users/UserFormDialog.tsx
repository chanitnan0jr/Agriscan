import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { FieldError } from '../../shared/api/client'
import { failureText, roleLabel, useLocale, type Locale } from '../../shared/i18n/locale'
import { FormField } from '../../shared/ui/FormField'
import { createUser, updateUser, userRoles, type ManagedUser, type TemporaryPassword, type UserPatchBody } from './usersApi'
import { usersCopy, userErrorKeys, userRuleKeys, type UsersText } from './usersCopy'
import { ModalDialog } from '../../shared/ui/ModalDialog'
import {
  classifyUserError, createUserBody, emptyUserValues, patchUserBody, validateUserValues, valuesFromUser,
  type UserFailure, type UserFormValues,
} from './usersWrite'

const addIcon = 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm10-3v6m3-3h-6'
const editIcon = 'M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z'

const errorKeys: Readonly<Record<string, (typeof userErrorKeys)[keyof typeof userErrorKeys]>> = userErrorKeys

function errorText(error: FieldError | undefined, t: UsersText): string | undefined {
  if (!error) return undefined
  const key = errorKeys[error.code]
  return key ? t[key] : error.message
}

export type UserSaved =
  | { readonly kind: 'created'; readonly result: TemporaryPassword }
  | { readonly kind: 'updated'; readonly user: ManagedUser }

async function saveNew(values: UserFormValues, token: string): Promise<UserSaved> {
  return { kind: 'created', result: await createUser(createUserBody(values), token) }
}

async function saveEdit(user: ManagedUser, body: UserPatchBody, token: string): Promise<UserSaved> {
  return { kind: 'updated', user: await updateUser(user.id, body, token) }
}

function failureMessage(failure: Exclude<UserFailure, { kind: 'invalid' | 'conflict' }>, locale: Locale): string {
  const t = usersCopy[locale]
  if (failure.kind === 'rule') return t[userRuleKeys[failure.code]]
  return failure.kind === 'missing' ? t.missing : failureText(failure.kind, locale)
}

function FailureAlert({ failure, rows, onReload, onSignIn }: {
  failure: UserFailure | null; rows: readonly string[]; onReload: () => void; onSignIn: () => void
}) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  if (rows.length > 0) {
    return (
      <section role="alert" className="ws-alert users-alert">
        <p className="ws-alert-title">{t.summaryTitle}</p>
        <ul className="users-error-list">{rows.map((row) => <li key={row}>{row}</li>)}</ul>
      </section>
    )
  }
  if (failure === null || failure.kind === 'invalid') return null
  if (failure.kind === 'conflict') {
    return (
      <section role="alert" className="ws-alert users-alert">
        <p className="ws-alert-title">{t.conflictTitle}</p>
        <p>{t.conflictBody}</p>
        <button type="button" className="ws-control" onClick={onReload}>{t.reload}</button>
      </section>
    )
  }
  return (
    <section role="alert" className="ws-alert users-alert">
      <p className="ws-alert-title">{failureMessage(failure, locale)}</p>
      {failure.kind === 'expired' && <button type="button" className="ws-control ws-primary" onClick={onSignIn}>{t.signIn}</button>}
    </section>
  )
}

type FormProps = {
  /** `null` creates a user; otherwise the user being edited. */
  user: ManagedUser | null
  /** Editing your own account: only the name can change. */
  self: boolean
  token: string
  onClose: () => void
  onSaved: (saved: UserSaved) => void
  /** Restart the form from the latest copy of the user after a version conflict. Rejects when that copy cannot be fetched. */
  onReload: () => Promise<void>
  onSignIn: () => void
}

/** First error per field, plus the sentences for the summary. An error on no listed field (such as `body`) still has to be said. */
function describeErrors(failure: UserFailure | null, t: UsersText) {
  const byField: Record<string, FieldError> = {}
  for (const error of failure?.kind === 'invalid' ? failure.errors : []) byField[error.field] ??= error
  const labels: Readonly<Record<string, string>> = { name: t.name, email: t.email, role: t.role }
  const rows = Object.values(byField).map((error) => {
    const label = labels[error.field]
    const text = errorText(error, t)
    return label ? `${label}: ${text}` : `${text}`
  })
  return { byField, rows }
}

/** The typed values and what saving or reloading did with them. */
function useUserForm({ user, self, token, onSaved, onReload }: Pick<FormProps, 'user' | 'self' | 'token' | 'onSaved' | 'onReload'>) {
  const [values, setValues] = useState<UserFormValues>(user ? valuesFromUser(user) : emptyUserValues)
  const [failure, setFailure] = useState<UserFailure | null>(null)
  const [pending, setPending] = useState<'save' | 'reload' | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const body = user ? patchUserBody(user, values, self) : null

  // Runs once the errors are on screen: the first invalid field takes focus.
  useEffect(() => {
    if (failure) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [failure])

  async function reload() {
    setPending('reload')
    try {
      await onReload()
    } catch (error) {
      setFailure(classifyUserError(error))
    } finally {
      setPending(null)
    }
  }

  async function save(request: () => Promise<UserSaved>) {
    setPending('save')
    try {
      onSaved(await request())
      setPending(null)
    } catch (error) {
      const next = classifyUserError(error)
      setFailure(next)
      setPending(null)
      // Deleted by someone else: reloading finds that out, closes this form and says so.
      if (next.kind === 'missing') await reload()
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const problems = validateUserValues(values)
    if (problems.length > 0) {
      setFailure({ kind: 'invalid', errors: problems })
      return
    }
    setFailure(null)
    if (user === null) {
      void save(() => saveNew(values, token))
      return
    }
    // The submit button is disabled while nothing changed; Enter in a field must not slip past that.
    if (body) void save(() => saveEdit(user, body, token))
  }

  function change(field: keyof UserFormValues, value: string) {
    setValues((previous) => ({ ...previous, [field]: value }))
  }

  return { values, change, failure, pending, formRef, body, submit, reload }
}

function UserFields({ values, change, errors, editing, self }: {
  values: UserFormValues
  change: (field: keyof UserFormValues, value: string) => void
  errors: Readonly<Record<string, FieldError>>
  editing: boolean
  self: boolean
}) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  const knownRole = userRoles.find((role) => role === values.role)
  return (
    <>
      <FormField label={t.name} requiredLabel={t.required} required error={errorText(errors['name'], t)}>
        {(props) => <input {...props} className="ws-field" name="name" value={values.name} autoComplete="off" onChange={(event) => change('name', event.currentTarget.value)} />}
      </FormField>
      <FormField label={t.email} requiredLabel={t.required} required error={errorText(errors['email'], t)} hint={editing && !self ? t.emailNote : undefined}>
        {(props) => (
          <input {...props} className={self ? 'ws-field ws-field-readonly' : 'ws-field'} name="email" type="email" value={values.email} autoComplete="off"
            readOnly={self} onChange={(event) => change('email', event.currentTarget.value)} />
        )}
      </FormField>
      <FormField label={t.role} requiredLabel={t.required} required error={errorText(errors['role'], t)}
        hint={knownRole ? t.roleHelp[knownRole] : undefined}>
        {(props) => (
          <select {...props} className="ws-field" name="role" value={values.role} disabled={self} onChange={(event) => change('role', event.currentTarget.value)}>
            {!knownRole && <option value={values.role} disabled>{roleLabel(values.role, locale)}</option>}
            {userRoles.map((role) => <option key={role} value={role}>{roleLabel(role, locale)}</option>)}
          </select>
        )}
      </FormField>
    </>
  )
}

/**
 * Create / edit pop-up. Mounted only while open: it takes focus on mount, gives it back to the opener on unmount, and keeps what was
 * typed when a save fails. A new `key` starts it over (used after "Reload latest").
 */
export function UserFormDialog({ user, self, token, onClose, onSaved, onReload, onSignIn }: FormProps) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  const { values, change, failure, pending, formRef, body, submit, reload } = useUserForm({ user, self, token, onSaved, onReload })
  const editing = user !== null
  const { byField, rows } = describeErrors(failure, t)
  const title = editing ? t.editTitle : t.createTitle
  const idleLabel = editing ? t.saveChanges : t.create
  const showSessionNote = editing && !self && body !== null && ('email' in body || 'role' in body)
  return (
    <ModalDialog title={title} icon={editing ? editIcon : addIcon} note={self ? t.selfHint : undefined} closeLabel={t.close}
      onClose={() => { if (!pending) onClose() }}>
      <form ref={formRef} aria-label={title} noValidate className="users-form" onSubmit={submit}>
        <UserFields values={values} change={change} errors={byField} editing={editing} self={self} />
        {showSessionNote && <p className="ws-section-note">{t.sessionNote}</p>}
        <FailureAlert failure={failure} rows={rows} onReload={() => { void reload() }} onSignIn={onSignIn} />
        <div className="ws-dialog-actions">
          <button type="button" className="ws-control" disabled={pending !== null} onClick={onClose}>{t.cancel}</button>
          <button type="submit" className="ws-control ws-primary" disabled={pending !== null || (editing && body === null)} aria-busy={pending !== null}>
            {pending === 'save' ? t.saving : idleLabel}
          </button>
        </div>
        {editing && body === null && <p className="ws-section-note">{t.nothingChanged}</p>}
      </form>
    </ModalDialog>
  )
}
