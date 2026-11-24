import { useState, type FormEvent, type RefObject } from 'react'
import type { ComponentProps } from 'react'

const text = {
  en: { signIn: 'Sign in', email: 'Email address', password: 'Password', close: 'Close', working: 'Please wait…', error: 'The request failed. Check your credentials or try again.', signOut: 'Sign out' },
  th: { signIn: 'เข้าสู่ระบบ', email: 'อีเมล', password: 'รหัสผ่าน', close: 'ปิด', working: 'กรุณารอสักครู่…', error: 'ดำเนินการไม่สำเร็จ กรุณาตรวจข้อมูลบัญชีหรือลองใหม่', signOut: 'ออกจากระบบ' },
} satisfies Record<'en' | 'th', Record<string, string>>

function Field(props: ComponentProps<'input'>) {
  return <input {...props} className="mt-1 w-full rounded-lg border border-brand/25 bg-canvas px-3 py-2.5" required />
}

export function SignInDialog({ dialog, locale }: { dialog: RefObject<HTMLDialogElement | null>; locale: keyof typeof text }) {
  const labels = text[locale]
  const [name, setName] = useState('')
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const form = event.currentTarget
    const credentials = new FormData(form)
    setFailed(false)
    setPending(true)
    try {
      const response = await fetch(`/api/v1/auth/${name ? 'logout' : 'login'}`, {
        method: 'POST',
        credentials: 'same-origin',
        signal: AbortSignal.timeout(15_000),
        ...(name ? {} : {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: credentials.get('email'), password: credentials.get('password') }),
        }),
      })
      if (!response.ok) throw new Error('Request failed')
      if (name) {
        setName('')
      } else {
        const result: { user?: { name?: string } } = await response.json()
        if (!result.user?.name) throw new Error('Invalid session response')
        form.reset()
        setName(result.user.name)
      }
    } catch {
      setFailed(true)
    } finally {
      setPending(false)
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="legacy-sign-in-title" className="m-auto w-[min(92%,28rem)] rounded-2xl border border-brand/15 bg-surface p-6 text-body shadow-modal backdrop:bg-black/55">
      <div className="flex items-start justify-between gap-4">
        <h2 id="legacy-sign-in-title" className="text-xl font-bold text-brand">{name || labels.signIn}</h2>
        <button type="button" onClick={() => dialog.current?.close()} aria-label={labels.close} className="cursor-pointer px-2 text-xl">×</button>
      </div>
      <form onSubmit={submit} className="mt-4 grid gap-3">
        {!name && <>
          <label>{labels.email}<Field type="email" name="email" autoComplete="username" /></label>
          <label>{labels.password}<Field type="password" name="password" autoComplete="current-password" /></label>
        </>}
        {failed && <p role="alert" className="text-sm text-brand">{labels.error}</p>}
        <button type="submit" disabled={pending} className="w-fit cursor-pointer rounded-full bg-brand px-5 py-2.5 text-sm font-bold text-white disabled:opacity-60">
          {pending ? labels.working : name ? labels.signOut : labels.signIn}
        </button>
      </form>
    </dialog>
  )
}
