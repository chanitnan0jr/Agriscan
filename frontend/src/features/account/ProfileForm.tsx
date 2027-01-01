import { Lock } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { classifyFailure, type RequestFailure } from '../../shared/api/client'
import { initials } from '../../shared/i18n/initials'
import { roleLabel, useLocale } from '../../shared/i18n/locale'
import { FormField } from '../../shared/ui/FormField'
import { updateAccountName, type Account } from './accountApi'
import { accountCopy } from './accountCopy'
import { fieldMessages } from './accountProblem'
import { GeneralAlert } from './GeneralAlert'

/** The name draft and what saving it did: validation, the request, and focus on whatever it produced. */
function useNameForm(current: string, token: string, onSaved: (account: Account) => void) {
  const [name, setName] = useState(current)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<RequestFailure | null>(null)
  const [done, setDone] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const doneRef = useRef<HTMLOutputElement>(null)
  const unchanged = name.trim() === current

  useEffect(() => {
    if (failure) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [failure])

  // The pressed button is disabled while saving and after it (nothing left to save), so the result takes focus.
  useEffect(() => {
    if (done) doneRef.current?.focus()
  }, [done])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || unchanged) return
    setDone(false)
    if (name.trim() === '') {
      setFailure({ kind: 'invalid', errors: [{ field: 'name', code: 'MISSING_REQUIRED_FIELD', message: 'required' }] })
      return
    }
    setFailure(null)
    setPending(true)
    try {
      const saved = await updateAccountName(name.trim(), token)
      setName(saved.name)
      setDone(true)
      onSaved(saved)
    } catch (error) {
      setFailure(classifyFailure(error))
    } finally {
      setPending(false)
    }
  }
  return { name, setName, pending, failure, done, unchanged, formRef, doneRef, submit }
}

/** Display name is the only editable field. Saved name, role badge and read-only email stay owned by the account record. */
export function ProfileForm({ account, token, onSaved, onSignIn }: {
  account: Account; token: string; onSaved: (account: Account) => void; onSignIn: () => void
}) {
  const { locale } = useLocale()
  const t = accountCopy[locale]
  const { name, setName, pending, failure, done, unchanged, formRef, doneRef, submit } = useNameForm(account.name, token, onSaved)
  return (
    <form ref={formRef} aria-label={t.profile} noValidate className="account-form" onSubmit={(event) => { void submit(event) }}>
      <div className="account-identity">
        <span className="account-avatar" aria-hidden="true">{initials(account.name)}</span>
        <div className="account-identity-text">
          <p className="account-identity-name">{account.name}</p>
          <p>
            <span className="sr-only">{t.role}</span>{' '}
            <span className="ws-badge">{roleLabel(account.role, locale)}</span>
          </p>
        </div>
      </div>
      <FormField label={t.name} requiredLabel={t.required} required error={fieldMessages(failure, t)['name']}>
        {(props) => <input {...props} className="ws-field" name="name" value={name} autoComplete="name" onChange={(event) => setName(event.currentTarget.value)} />}
      </FormField>
      <FormField label={t.email} requiredLabel={t.required} hint={t.profileNote}>
        {(props) => (
          <div className="account-field-leading">
            <Lock className="size-4 account-field-icon" aria-hidden="true" />
            <input {...props} className="ws-field ws-field-readonly" name="email" value={account.email} readOnly />
          </div>
        )}
      </FormField>
      {failure && failure.kind !== 'invalid' && <GeneralAlert kind={failure.kind} onSignIn={onSignIn} />}
      <output ref={doneRef} tabIndex={-1} className={done ? 'ws-notice' : 'sr-only'}>{done && t.nameSaved}</output>
      <div className="account-actions">
        <button type="submit" className="ws-control ws-primary" disabled={pending || unchanged} aria-busy={pending}>
          {pending ? t.saving : t.saveName}
        </button>
      </div>
    </form>
  )
}
