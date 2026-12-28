import { useEffect, useId, useState, type ComponentProps, type FormEvent, type RefObject } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { ApiError } from '../../shared/api/client'
import emblem from '../../shared/assets/thammasat-emblem.webp'
import { appCopy, failureText, useLocale, type Locale } from '../../shared/i18n/locale'
import { useAuth } from './auth'

const en = {
  signIn: 'Sign in',
  subtitle: 'Use your invited account.',
  email: 'Email address',
  password: 'Password',
  showPassword: 'Show password',
  hidePassword: 'Hide password',
  close: 'Close',
  working: 'Please wait…',
  invalidCredentials: 'The email or password is wrong.',
  unreachable: 'The server cannot be reached. Check your connection and try again.',
  signOut: 'Sign out',
  myAccount: 'My account',
  temporaryExpired: 'Your temporary password has expired. Ask an administrator for a new one.',
  serviceUnavailable: 'The service is not available right now. Please try again in a moment.',
  or: 'or',
  google: 'Continue with Google',
  googleNotInvited: 'This Google account has not been invited, or it is switched off. Ask an administrator.',
  googleFailed: 'Google sign-in did not work. Please try again.',
  googleUnavailable: 'Google sign-in is not available now. Use your email and password.',
} as const

type DialogText = { readonly [K in keyof typeof en]: string }

const text = {
  en,
  th: {
    signIn: 'เข้าสู่ระบบ',
    subtitle: 'ใช้บัญชีที่ได้รับเชิญ',
    email: 'อีเมล',
    password: 'รหัสผ่าน',
    showPassword: 'แสดงรหัสผ่าน',
    hidePassword: 'ซ่อนรหัสผ่าน',
    close: 'ปิด',
    working: 'กรุณารอสักครู่…',
    invalidCredentials: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง',
    unreachable: 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาตรวจสอบการเชื่อมต่อแล้วลองใหม่',
    signOut: 'ออกจากระบบ',
    myAccount: 'บัญชีของฉัน',
    temporaryExpired: 'รหัสผ่านชั่วคราวหมดอายุแล้ว กรุณาขอรหัสใหม่จากผู้ดูแลระบบ',
    serviceUnavailable: 'ระบบยังไม่พร้อมใช้งานชั่วคราว กรุณาลองใหม่อีกครั้ง',
    or: 'หรือ',
    google: 'เข้าสู่ระบบด้วย Google',
    googleNotInvited: 'บัญชี Google นี้ยังไม่ได้รับเชิญหรือถูกปิดใช้งาน กรุณาติดต่อผู้ดูแลระบบ',
    googleFailed: 'เข้าสู่ระบบด้วย Google ไม่สำเร็จ กรุณาลองใหม่',
    googleUnavailable: 'ขณะนี้เข้าสู่ระบบด้วย Google ไม่ได้ กรุณาใช้อีเมลและรหัสผ่าน',
  },
} as const satisfies Record<Locale, DialogText>

type FailureKind = 'invalidCredentials' | 'unreachable' | 'rate' | 'temporaryExpired' | 'serviceUnavailable' | 'failed'
type SubmitState = 'idle' | 'pending' | FailureKind

/** What went wrong. Signing out never mentions a password, whatever the server says. */
function failureKind(error: unknown, signedIn: boolean): FailureKind {
  if (!(error instanceof ApiError)) return 'unreachable'
  if (error.status === 503) return 'serviceUnavailable'
  if (error.status === 429) return 'rate'
  if (signedIn) return 'failed'
  if (error.code === 'TEMPORARY_PASSWORD_EXPIRED') return 'temporaryExpired'
  if (error.code === 'INVALID_CREDENTIALS') return 'invalidCredentials'
  return 'failed'
}

/** The one alert of the dialog: what became of the last try, or, before any, why Google sent the person back. */
function alertMessage(state: SubmitState, googleError: string | null, locale: Locale): string | null {
  const labels = text[locale]
  if (state === 'pending') return null
  if (state === 'rate' || state === 'failed') return failureText(state, locale)
  if (state !== 'idle') return labels[state]
  if (!googleError) return null
  if (googleError === 'RATE_LIMIT_EXCEEDED') return failureText('rate', locale)
  if (googleError === 'SERVICE_UNAVAILABLE') return labels.googleUnavailable
  return googleError === 'ACCOUNT_NOT_INVITED' ? labels.googleNotInvited : labels.googleFailed
}

function readCredentials(form: HTMLFormElement): { readonly email: string; readonly password: string } | null {
  const credentials = new FormData(form)
  const email = credentials.get('email')
  const password = credentials.get('password')
  return typeof email === 'string' && typeof password === 'string' ? { email, password } : null
}

/** The page a Google sign-in returns to: this one, without the error an earlier attempt left in it. */
function returnPath(): string {
  const url = new URL(window.location.href)
  url.searchParams.delete('signin_error')
  return url.pathname + url.search
}

function Field({ className = '', ...props }: ComponentProps<'input'>) {
  return <input {...props} className={`ws-field ${className} mt-1 w-full rounded-md border border-[var(--ws-border-strong)] bg-surface px-3 py-2 text-sm`} required />
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="size-4 shrink-0" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.6 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.6-.4-3.9z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z" />
    </svg>
  )
}

export function SignInDialog({ dialog }: { dialog: RefObject<HTMLDialogElement | null> }) {
  const { locale } = useLocale()
  const { session, login, logout } = useAuth()
  const titleId = useId()
  const labels = text[locale]
  const [submitState, setSubmitState] = useState<SubmitState>('idle')
  const [showPassword, setShowPassword] = useState(false)
  const [params, setParams] = useSearchParams()
  // A failed Google sign-in comes back as a redirect with this parameter: open and say why.
  const googleError = params.get('signin_error')

  useEffect(() => {
    if (googleError) dialog.current?.showModal()
  }, [googleError, dialog])

  function forgetGoogleError() {
    if (!googleError) return
    const rest = new URLSearchParams(params)
    rest.delete('signin_error')
    setParams(rest, { replace: true })
  }

  async function runAction(action: () => Promise<void>) {
    setSubmitState('pending')
    try {
      await action()
      setSubmitState('idle')
      setShowPassword(false)
      dialog.current?.close()
    } catch (error) {
      setSubmitState(failureKind(error, session !== null))
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitState === 'pending') return

    if (session) {
      await runAction(logout)
      return
    }

    const credentials = readCredentials(event.currentTarget)
    if (!credentials) {
      setSubmitState('invalidCredentials')
      return
    }

    await runAction(() => login(credentials.email, credentials.password))
  }

  const pending = submitState === 'pending'
  const actionLabel = session ? labels.signOut : labels.signIn
  const submitLabel = pending ? labels.working : actionLabel
  const alertText = alertMessage(submitState, googleError, locale)

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={(event) => {
        // However it closed, the next opening starts with empty fields.
        event.currentTarget.querySelector('form')?.reset()
        forgetGoogleError()
        setShowPassword(false)
        setSubmitState((prev) => (prev === 'pending' ? prev : 'idle'))
      }}
      className="m-auto w-[min(92%,25.5rem)] rounded-xl border border-[var(--ws-border)] bg-surface p-6 text-body shadow-modal backdrop:bg-black/55"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <img src={emblem} alt="" width={32} height={32} className="size-8 shrink-0" />
          <p className="text-xs font-semibold tracking-tight text-brand">CoE-GFS · AgriScan Pro</p>
        </div>
        <button type="button" onClick={() => dialog.current?.close()} aria-label={labels.close} className="grid size-8 cursor-pointer place-items-center rounded-md text-xl text-muted hover:bg-[var(--ws-surface-subtle)] hover:text-body">×</button>
      </div>
      <h2 id={titleId} className="mt-4 text-xl font-semibold tracking-tight text-body">{session ? session.user.name : labels.signIn}</h2>
      <p className="mt-1 text-sm text-muted">{session ? session.user.email : labels.subtitle}</p>
      <form aria-labelledby={titleId} onSubmit={submit} className="mt-5 grid gap-3.5">
        {!session && (
          <>
            <label className="grid text-xs font-semibold text-muted">{labels.email}<Field type="email" name="email" autoComplete="username" /></label>
            <div className="grid text-xs font-semibold text-muted">
              <label htmlFor={`${titleId}-pw`}>{labels.password}</label>
              <div className="relative">
                <Field id={`${titleId}-pw`} className="pe-11!" type={showPassword ? 'text' : 'password'} name="password" autoComplete="current-password" />
                <button
                  type="button"
                  aria-label={showPassword ? labels.hidePassword : labels.showPassword}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-1.5 bottom-1.5 grid size-8 cursor-pointer place-items-center rounded-md text-muted hover:bg-[var(--ws-surface-subtle)] hover:text-body"
                >
                  {showPassword ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
                </button>
              </div>
              <Link to="/forgot-password" onClick={() => dialog.current?.close()} className="mt-1 w-fit py-1 font-normal text-brand underline">{appCopy[locale].forgotPassword}</Link>
            </div>
          </>
        )}
        {alertText && <p role="alert" className="text-sm text-danger">{alertText}</p>}
        <div className={session ? 'flex flex-wrap items-center gap-2.5' : 'grid gap-3'}>
          <button type="submit" disabled={pending} className={`ws-control ws-primary${session ? '' : ' w-full'}`}>
            {submitLabel}
          </button>
          {session && !session.user.must_change_password && (
            <Link to="/account" onClick={() => dialog.current?.close()} className="ws-control">{labels.myAccount}</Link>
          )}
          {!session && (
            <>
              <div className="flex items-center gap-3 text-xs text-muted">
                <span className="h-px flex-1 bg-[var(--ws-border)]" aria-hidden="true" />
                <span>{labels.or}</span>
                <span className="h-px flex-1 bg-[var(--ws-border)]" aria-hidden="true" />
              </div>
              <a
                href={`/api/v1/auth/google/start?redirect_to=${encodeURIComponent(returnPath())}`}
                className="ws-control w-full"
              >
                <GoogleMark />
                {labels.google}
              </a>
            </>
          )}
        </div>
      </form>
    </dialog>
  )
}
