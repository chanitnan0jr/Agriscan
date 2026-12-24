import { useId, useState, type ComponentProps, type FormEvent, type RefObject } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../../shared/api/client'
import { useLocale, type Locale } from '../../shared/i18n/locale'
import { useAuth } from './auth'

const en = {
  signIn: 'Sign in',
  email: 'Email address',
  password: 'Password',
  close: 'Close',
  working: 'Please wait…',
  error: 'The request failed. Check your credentials or try again.',
  signOut: 'Sign out',
  myAccount: 'My account',
  temporaryExpired: 'Your temporary password has expired. Ask an administrator for a new one.',
  google: 'Continue with Google',
} as const

type DialogText = { readonly [K in keyof typeof en]: string }

const text = {
  en,
  th: {
    signIn: 'เข้าสู่ระบบ',
    email: 'อีเมล',
    password: 'รหัสผ่าน',
    close: 'ปิด',
    working: 'กรุณารอสักครู่…',
    error: 'ดำเนินการไม่สำเร็จ กรุณาตรวจข้อมูลบัญชีหรือลองใหม่',
    signOut: 'ออกจากระบบ',
    myAccount: 'บัญชีของฉัน',
    temporaryExpired: 'รหัสผ่านชั่วคราวหมดอายุแล้ว กรุณาขอรหัสใหม่จากผู้ดูแลระบบ',
    google: 'เข้าสู่ระบบด้วย Google',
  },
} as const satisfies Record<Locale, DialogText>

type SubmitState = 'idle' | 'pending' | 'failed' | 'temporaryExpired'

const secondaryAction = 'inline-flex min-h-10 items-center rounded-full border border-brand/30 px-4 py-2 text-sm font-semibold text-brand hover:bg-brand/10'

function readCredentials(form: HTMLFormElement): { readonly email: string; readonly password: string } | null {
  const credentials = new FormData(form)
  const email = credentials.get('email')
  const password = credentials.get('password')
  return typeof email === 'string' && typeof password === 'string' ? { email, password } : null
}

function Field(props: ComponentProps<'input'>) {
  return <input {...props} className="mt-1 w-full rounded-lg border border-brand/25 bg-canvas px-3 py-2.5" required />
}

export function SignInDialog({ dialog }: { dialog: RefObject<HTMLDialogElement | null> }) {
  const { locale } = useLocale()
  const { session, login, logout } = useAuth()
  const titleId = useId()
  const labels = text[locale]
  const [submitState, setSubmitState] = useState<SubmitState>('idle')

  async function runAction(action: () => Promise<void>) {
    setSubmitState('pending')
    try {
      await action()
      setSubmitState('idle')
      dialog.current?.close()
    } catch (error) {
      setSubmitState(error instanceof ApiError && error.code === 'TEMPORARY_PASSWORD_EXPIRED' ? 'temporaryExpired' : 'failed')
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitState === 'pending') return

    const form = event.currentTarget
    if (session) {
      await runAction(logout)
      return
    }

    const credentials = readCredentials(form)
    if (!credentials) {
      setSubmitState('failed')
      return
    }

    await runAction(async () => {
      await login(credentials.email, credentials.password)
      form.reset()
    })
  }

  const pending = submitState === 'pending'
  const actionLabel = session ? labels.signOut : labels.signIn
  const submitLabel = pending ? labels.working : actionLabel

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={() => setSubmitState((prev) => (prev === 'pending' ? prev : 'idle'))}
      className="m-auto w-[min(92%,28rem)] rounded-2xl border border-brand/15 bg-surface p-6 text-body shadow-modal backdrop:bg-black/55"
    >
      <div className="flex items-start justify-between gap-4">
        <h2 id={titleId} className="text-xl font-bold text-brand">{session ? session.user.name : labels.signIn}</h2>
        <button type="button" onClick={() => dialog.current?.close()} aria-label={labels.close} className="cursor-pointer px-2 text-xl">×</button>
      </div>
      {session && <p className="mt-1 text-sm text-muted">{session.user.email}</p>}
      <form aria-labelledby={titleId} onSubmit={submit} className="mt-4 grid gap-3">
        {!session && (
          <>
            <label>{labels.email}<Field type="email" name="email" autoComplete="username" /></label>
            <label>{labels.password}<Field type="password" name="password" autoComplete="current-password" /></label>
          </>
        )}
        {submitState === 'failed' && <p role="alert" className="text-sm text-brand">{labels.error}</p>}
        {submitState === 'temporaryExpired' && <p role="alert" className="text-sm text-brand">{labels.temporaryExpired}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={pending} className="w-fit cursor-pointer rounded-full bg-brand px-5 py-2.5 text-sm font-bold text-white disabled:opacity-60">
            {submitLabel}
          </button>
          {session && !session.user.must_change_password && (
            <Link to="/account" onClick={() => dialog.current?.close()} className={secondaryAction}>{labels.myAccount}</Link>
          )}
          {!session && (
            <a
              href={`/api/v1/auth/google/start?redirect_to=${encodeURIComponent(window.location.pathname + window.location.search)}`}
              className={secondaryAction}
            >
              {labels.google}
            </a>
          )}
        </div>
      </form>
    </dialog>
  )
}
