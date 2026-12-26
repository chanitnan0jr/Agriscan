import { useState } from 'react'
import { roleLabel, useLocale, type Locale } from '../../shared/i18n/locale'
import { Disclosure } from '../../shared/ui/Disclosure'
import { DEV_PASSWORD, devAccounts } from './devAccounts'

const en = {
  switcher: 'Switch developer account',
  viewAs: (label: string) => `View as ${label}`,
  seedError: 'Run `./scripts/seed-dev.sh` first to create the dev accounts.',
} as const

type Copy = { readonly [K in keyof typeof en]: (typeof en)[K] extends string ? string : (label: string) => string }

const copy = {
  en,
  th: {
    switcher: 'สลับบัญชีนักพัฒนา',
    viewAs: (label: string) => `มุมมอง: ${label}`,
    seedError: 'กรุณารัน `./scripts/seed-dev.sh` ก่อนเพื่อสร้างบัญชี dev',
  },
} as const satisfies Record<Locale, Copy>

type SwitchState = 'idle' | 'pending' | 'failed'

type DevAccountSwitcherProps = {
  currentEmail: string | null
  login: (email: string, password: string) => Promise<unknown>
  logout: () => Promise<unknown>
}

export function DevAccountSwitcher({ currentEmail, login, logout }: DevAccountSwitcherProps) {
  const { locale } = useLocale()
  const t = copy[locale]
  const [state, setState] = useState<SwitchState>('idle')

  const activeAccount = devAccounts.find((account) => account.email === currentEmail)
  const guest = roleLabel('guest', locale)
  const accountLabel = (account: (typeof devAccounts)[number]) => {
    const role = roleLabel(account.role, locale)
    return 'variant' in account ? `${role} ${account.variant}` : role
  }
  const currentLabel = activeAccount ? accountLabel(activeAccount) : guest
  const pending = state === 'pending'

  async function select(email: string | null) {
    setState('pending')
    try {
      if (email === null) {
        await logout()
      } else {
        await login(email, DEV_PASSWORD)
      }
      setState('idle')
    } catch {
      setState('failed')
    }
  }

  return (
    <Disclosure label={`${t.switcher} · ${currentLabel}`} triggerClassName="ws-pill"
      className="max-sm:static! max-sm:[&>.ws-popover]:inset-x-4! max-sm:[&>.ws-popover]:w-auto!"
      icon={
      <>
        <svg viewBox="0 0 24 24" className="size-4 text-brand" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3 4 6v6c0 4.5 3.2 8 8 9 4.8-1 8-4.5 8-9V6l-8-3Z" />
        </svg>
        <span className="hidden sm:inline">{t.viewAs(currentLabel)}</span>
        <span aria-hidden="true" className="ws-chevron" />
      </>
    }>
      <div className="grid gap-1.5">
        {state === 'failed' && <p role="alert" className="ws-section-note text-danger">{t.seedError}</p>}
        <button
          type="button"
          className="ws-control w-full justify-between"
          aria-current={currentEmail === null ? 'true' : undefined}
          disabled={pending}
          aria-busy={pending}
          onClick={() => void select(null)}
        >
          {guest}
        </button>
        {devAccounts.map((account) => (
          <button
            key={account.id}
            type="button"
            className="ws-control w-full justify-between"
            aria-current={activeAccount?.id === account.id ? 'true' : undefined}
            disabled={pending}
            aria-busy={pending}
            onClick={() => void select(account.email)}
          >
            <span>{accountLabel(account)}</span>
            <span className="ws-section-note">{account.note[locale]}</span>
          </button>
        ))}
      </div>
    </Disclosure>
  )
}
