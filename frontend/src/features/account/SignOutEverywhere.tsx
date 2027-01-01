import { Laptop } from 'lucide-react'
import { useState } from 'react'
import { classifyFailure, type RequestFailure } from '../../shared/api/client'
import { useLocale } from '../../shared/i18n/locale'
import { useAuth } from '../auth/auth'
import { accountCopy } from './accountCopy'
import { GeneralAlert } from './GeneralAlert'

/** Ends every session of the account, for a lost phone or a shared computer. Success signs this device out too, so the page closes. */
export function SignOutEverywhere({ onSignIn }: { onSignIn: () => void }) {
  const { locale } = useLocale()
  const t = accountCopy[locale]
  const { logout } = useAuth()
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<RequestFailure | null>(null)

  async function signOut() {
    setFailure(null)
    setPending(true)
    try {
      await logout(true)
    } catch (error) {
      setFailure(classifyFailure(error))
    } finally {
      setPending(false)
    }
  }
  return (
    <div className="account-security-block account-devices">
      <div className="account-security-row account-devices-row">
        <div className="account-security-info">
          <Laptop className="size-5 shrink-0 text-brand" aria-hidden="true" />
          <div className="account-security-text">
            <h3 className="account-subhead">{t.devices}</h3>
            <p className="ws-section-note">{t.devicesNote}</p>
          </div>
        </div>
        <button
          type="button"
          className="ws-control account-brand-outline"
          disabled={pending}
          aria-busy={pending}
          onClick={() => { void signOut() }}
        >
          {pending ? t.signingOut : t.signOutEverywhere}
        </button>
      </div>
      {failure && <GeneralAlert kind={failure.kind} onSignIn={onSignIn} />}
    </div>
  )
}
