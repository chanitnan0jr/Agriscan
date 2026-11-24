import { useState, type ComponentProps, type FormEvent, type RefObject } from 'react'
import { useLocale, type Locale } from '../../shared/i18n/locale'

const en = {
  signIn: 'Sign in',
  email: 'Email address',
  password: 'Password',
  close: 'Close',
  working: 'Please wait…',
  error: 'The request failed. Check your credentials or try again.',
  signOut: 'Sign out',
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
  },
} as const satisfies Record<Locale, DialogText>

type AuthDialogState =
  | { readonly status: 'signed_out'; readonly failed: boolean }
  | { readonly status: 'pending'; readonly userName: string | null }
  | { readonly status: 'signed_in'; readonly userName: string; readonly failed: boolean }

function isLoginResponse(value: unknown): value is { readonly user: { readonly name: string } } {
  if (typeof value !== 'object' || value === null || !('user' in value)) return false
  const { user } = value
  return typeof user === 'object' && user !== null && 'name' in user && typeof user.name === 'string' && user.name.length > 0
}

function Field(props: ComponentProps<'input'>) {
  return <input {...props} className="mt-1 w-full rounded-lg border border-brand/25 bg-canvas px-3 py-2.5" required />
}

export function SignInDialog({ dialog }: { dialog: RefObject<HTMLDialogElement | null> }) {
  const { locale } = useLocale()
  const labels = text[locale]
  const [state, setState] = useState<AuthDialogState>({ status: 'signed_out', failed: false })

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (state.status === 'pending') return

    const form = event.currentTarget
    if (state.status === 'signed_in') {
      const currentUser = state.userName
      setState({ status: 'pending', userName: currentUser })
      try {
        const response = await fetch('/api/v1/auth/logout', {
          method: 'POST',
          credentials: 'same-origin',
          signal: AbortSignal.timeout(15_000),
        })
        if (!response.ok) throw new Error('Request failed')
        setState({ status: 'signed_out', failed: false })
      } catch {
        setState({ status: 'signed_in', userName: currentUser, failed: true })
      }
      return
    }

    const credentials = new FormData(form)
    const email = credentials.get('email')
    const password = credentials.get('password')
    if (typeof email !== 'string' || typeof password !== 'string') {
      setState({ status: 'signed_out', failed: true })
      return
    }

    setState({ status: 'pending', userName: null })
    try {
      const response = await fetch('/api/v1/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        signal: AbortSignal.timeout(15_000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      })
      if (!response.ok) throw new Error('Request failed')
      const body: unknown = await response.json()
      if (!isLoginResponse(body)) throw new Error('Invalid session response')
      form.reset()
      setState({ status: 'signed_in', userName: body.user.name, failed: false })
    } catch {
      setState({ status: 'signed_out', failed: true })
    }
  }

  const userName = state.status === 'signed_out' ? null : state.userName
  const pending = state.status === 'pending'
  const failed = state.status !== 'pending' && state.failed

  return (
    <dialog ref={dialog} aria-labelledby="legacy-sign-in-title" className="m-auto w-[min(92%,28rem)] rounded-2xl border border-brand/15 bg-surface p-6 text-body shadow-modal backdrop:bg-black/55">
      <div className="flex items-start justify-between gap-4">
        <h2 id="legacy-sign-in-title" className="text-xl font-bold text-brand">{userName ?? labels.signIn}</h2>
        <button type="button" onClick={() => dialog.current?.close()} aria-label={labels.close} className="cursor-pointer px-2 text-xl">×</button>
      </div>
      <form onSubmit={submit} className="mt-4 grid gap-3">
        {userName === null && (
          <>
            <label>{labels.email}<Field type="email" name="email" autoComplete="username" /></label>
            <label>{labels.password}<Field type="password" name="password" autoComplete="current-password" /></label>
          </>
        )}
        {failed && <p role="alert" className="text-sm text-brand">{labels.error}</p>}
        <button type="submit" disabled={pending} className="w-fit cursor-pointer rounded-full bg-brand px-5 py-2.5 text-sm font-bold text-white disabled:opacity-60">
          {pending ? labels.working : userName ? labels.signOut : labels.signIn}
        </button>
      </form>
    </dialog>
  )
}
