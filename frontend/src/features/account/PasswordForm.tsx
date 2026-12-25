import { useEffect, useRef, useState, type FormEvent } from 'react'
import { classifyFailure, type FieldError, type RequestFailure } from '../../shared/api/client'
import { useLocale } from '../../shared/i18n/locale'
import { FormField } from '../../shared/ui/FormField'
import type { AuthSession } from '../auth/auth'
import { changePassword } from './accountApi'
import { accountCopy } from './accountCopy'
import { fieldMessages, passwordMaxLength, passwordMinLength } from './accountProblem'
import { GeneralAlert } from './GeneralAlert'

type Values = { readonly current: string; readonly next: string; readonly repeat: string }
const emptyValues: Values = { current: '', next: '', repeat: '' }
/** Checks the new password the way the server will, so the common mistakes never leave the page. */
function validate(values: Values, needsCurrent: boolean): FieldError[] {
  const errors: FieldError[] = []
  const add = (field: string, code: string) => errors.push({ field, code, message: code })
  const length = [...values.next].length
  if (needsCurrent && values.current === '') add('current_password', 'MISSING_REQUIRED_FIELD')
  if (length === 0) add('new_password', 'MISSING_REQUIRED_FIELD')
  else if (length < passwordMinLength) add('new_password', 'PASSWORD_TOO_SHORT')
  else if (length > passwordMaxLength) add('new_password', 'PASSWORD_TOO_LONG')
  if (values.repeat !== values.next) add('repeat', 'PASSWORD_MISMATCH')
  return errors
}

function PasswordInput({ name, label, value, shown, autoComplete, hint, error, onChange }: {
  name: string; label: string; value: string; shown: boolean; autoComplete: string; hint?: string; error: string | undefined
  onChange: (value: string) => void
}) {
  const { locale } = useLocale()
  return (
    <FormField label={label} requiredLabel={accountCopy[locale].required} required hint={hint} error={error}>
      {(props) => (
        <input {...props} className="ws-field" name={name} type={shown ? 'text' : 'password'} value={value} autoComplete={autoComplete}
          autoCapitalize="none" spellCheck={false} onChange={(event) => onChange(event.currentTarget.value)} />
      )}
    </FormField>
  )
}

type PasswordFormProps = {
  /** Names the form for assistive technology. */
  title: string
  token: string
  /** Tells password managers which account the new password belongs to. */
  email: string
  /** Extra help under the current-password field. */
  currentHint?: string
  /** An account that already has a password must prove it; a Google-only account (or none yet) sets its first one. */
  hasPassword: boolean
  /** Receives the fresh session the server returns, so the page keeps the user signed in. */
  onChanged: (session: AuthSession) => void
  onSignIn: () => void
}

/** The three passwords and what submitting them did: the local checks, the request, and focus on whatever it produced. */
function usePasswordChange({ token, hasPassword, onChanged }: Pick<PasswordFormProps, 'token' | 'hasPassword' | 'onChanged'>) {
  const [values, setValues] = useState(emptyValues)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<RequestFailure | null>(null)
  const [done, setDone] = useState<'passwordChanged' | 'passwordSet' | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const doneRef = useRef<HTMLOutputElement>(null)

  // Runs once the errors are on screen: the first invalid field takes focus.
  useEffect(() => {
    if (failure) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [failure])

  // The pressed button was disabled while saving and lost focus, so the result takes it.
  useEffect(() => {
    if (done) doneRef.current?.focus()
  }, [done])

  function change(field: keyof Values, value: string) {
    setValues((previous) => ({ ...previous, [field]: value }))
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setDone(null)
    const errors = validate(values, hasPassword)
    if (errors.length > 0) {
      setFailure({ kind: 'invalid', errors })
      return
    }
    setFailure(null)
    setPending(true)
    try {
      const session = await changePassword(hasPassword ? values.current : null, values.next, token)
      setValues(emptyValues)
      setDone(hasPassword ? 'passwordChanged' : 'passwordSet')
      onChanged(session)
    } catch (error) {
      setFailure(classifyFailure(error))
    } finally {
      setPending(false)
    }
  }
  return { values, change, pending, failure, done, formRef, doneRef, submit }
}

type PasswordFieldsProps = {
  values: Values
  change: (field: keyof Values, value: string) => void
  failure: RequestFailure | null
  hasPassword: boolean
  currentHint: string | undefined
}

function PasswordFields({ values, change, failure, hasPassword, currentHint }: PasswordFieldsProps) {
  const { locale } = useLocale()
  const t = accountCopy[locale]
  const [shown, setShown] = useState(false)
  const messages = fieldMessages(failure, t)
  return (
    <>
      {hasPassword && (
        <PasswordInput shown={shown} name="current_password" label={t.currentPassword} value={values.current} autoComplete="current-password"
          {...(currentHint ? { hint: currentHint } : {})} error={messages['current_password']} onChange={(value) => change('current', value)} />
      )}
      <PasswordInput shown={shown} name="new_password" label={t.newPassword} value={values.next} autoComplete="new-password"
        hint={t.passwordRule} error={messages['new_password']} onChange={(value) => change('next', value)} />
      <PasswordInput shown={shown} name="repeat" label={t.repeatPassword} value={values.repeat} autoComplete="new-password"
        error={messages['repeat']} onChange={(value) => change('repeat', value)} />
      <label className="account-show">
        <input type="checkbox" checked={shown} onChange={(event) => setShown(event.currentTarget.checked)} />
        {t.showPasswords}
      </label>
    </>
  )
}

export function PasswordForm({ title, token, email, currentHint, hasPassword, onChanged, onSignIn }: PasswordFormProps) {
  const { locale } = useLocale()
  const t = accountCopy[locale]
  const { values, change, pending, failure, done, formRef, doneRef, submit } = usePasswordChange({ token, hasPassword, onChanged })
  const idleLabel = hasPassword ? t.changePassword : t.setPassword
  return (
    <form ref={formRef} aria-label={title} noValidate className="account-form" onSubmit={(event) => { void submit(event) }}>
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <PasswordFields values={values} change={change} failure={failure} hasPassword={hasPassword} currentHint={currentHint} />
      {failure && failure.kind !== 'invalid' && <GeneralAlert kind={failure.kind} onSignIn={onSignIn} />}
      <output ref={doneRef} tabIndex={-1} className={done ? 'ws-notice' : 'sr-only'}>{done && t[done]}</output>
      <div className="account-actions">
        <button type="submit" className="ws-control ws-primary" disabled={pending} aria-busy={pending}>
          {pending ? t.savingPassword : idleLabel}
        </button>
      </div>
    </form>
  )
}
