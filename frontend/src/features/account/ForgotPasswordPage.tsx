import { useEffect, useRef, useState, type FormEvent } from 'react'
import { classifyFailure, type RequestFailure } from '../../shared/api/client'
import { failureText, useLocale } from '../../shared/i18n/locale'
import { FormField } from '../../shared/ui/FormField'
import { PageHeading } from '../../shared/ui/PageHeading'
import { accountCopy, fillEmail } from './accountCopy'
import { canResetByEmail, requestPasswordReset } from './passwordResetApi'
import './Account.css'

type Step = { readonly name: 'checking' | 'off' | 'form' } | { readonly name: 'sent'; readonly email: string }
type Problem = 'email' | RequestFailure['kind']

function EmailForm({ onSent }: { onSent: (email: string) => void }) {
  const { locale } = useLocale()
  const t = accountCopy[locale]
  const [email, setEmail] = useState('')
  const [pending, setPending] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)
  const input = useRef<HTMLInputElement>(null)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    if (!input.current?.validity.valid) {
      setProblem('email')
      input.current?.focus()
      return
    }
    setProblem(null)
    setPending(true)
    try {
      await requestPasswordReset(email)
      onSent(email)
    } catch (error) {
      setProblem(classifyFailure(error).kind)
      setPending(false)
    }
  }

  return (
    <form aria-label={t.forgotTitle} noValidate className="account-form" onSubmit={(event) => { void submit(event) }}>
      <FormField label={t.email} requiredLabel={t.required} required error={problem === 'email' ? t.errEmail : undefined}>
        {(props) => (
          <input {...props} ref={input} className="ws-field" type="email" name="email" autoComplete="username" required value={email}
            onChange={(event) => setEmail(event.currentTarget.value)} />
        )}
      </FormField>
      {problem && problem !== 'email' && (
        <section role="alert" className="ws-alert"><p className="ws-alert-title">{failureText(problem, locale)}</p></section>
      )}
      <div className="account-actions">
        <button type="submit" className="ws-control ws-primary" disabled={pending} aria-busy={pending}>{pending ? t.forgotSending : t.forgotSend}</button>
      </div>
    </form>
  )
}

function Sent({ email, onAgain }: { email: string; onAgain: () => void }) {
  const { locale } = useLocale()
  const t = accountCopy[locale]
  const heading = useRef<HTMLHeadingElement>(null)
  // The pressed button is gone, so the result takes the focus.
  useEffect(() => heading.current?.focus(), [])
  return (
    <>
      <h2 ref={heading} tabIndex={-1} className="ws-section-title">{t.forgotSentTitle}</h2>
      <p className="mt-2 break-words">{fillEmail(t.forgotSent, email)}</p>
      <p className="ws-section-note mt-2">{t.forgotSentHelp}</p>
      <div className="account-actions mt-4"><button type="button" className="ws-control" onClick={onAgain}>{t.forgotAgain}</button></div>
    </>
  )
}

/** /forgot-password: asks for a link to set a new password, or says whom to ask where the server sends no email. */
export default function ForgotPasswordPage() {
  const { locale } = useLocale()
  const t = accountCopy[locale]
  const [step, setStep] = useState<Step>({ name: 'checking' })

  useEffect(() => {
    const controller = new AbortController()
    canResetByEmail(controller.signal)
      .then((enabled) => setStep({ name: enabled ? 'form' : 'off' }))
      // The form then says what is wrong, with a button to try again.
      .catch(() => { if (!controller.signal.aborted) setStep({ name: 'form' }) })
    return () => controller.abort()
  }, [])

  return (
    <section className="ws-page">
      <PageHeading title={t.forgotTitle} {...(step.name === 'form' ? { description: t.forgotIntro } : {})} />
      <div className="account-sections">
        <div className="ws-surface"><div className="ws-surface-body">
          {step.name === 'checking' && <output className="text-sm text-muted">{t.forgotChecking}</output>}
          {step.name === 'off' && <p>{t.forgotOff}</p>}
          {step.name === 'form' && <EmailForm onSent={(email) => setStep({ name: 'sent', email })} />}
          {step.name === 'sent' && <Sent email={step.email} onAgain={() => setStep({ name: 'form' })} />}
        </div></div>
      </div>
    </section>
  )
}
