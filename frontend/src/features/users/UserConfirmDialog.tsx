import type { ReactNode } from 'react'
import { fillTemplate, useLocale } from '../../shared/i18n/locale'
import { ConfirmDialog } from '../../shared/ui/ConfirmDialog'
import type { ManagedUser } from './usersApi'
import { usersCopy } from './usersCopy'

export type ConfirmKind = 'reset' | 'deactivate' | 'reactivate' | 'delete'
export type ConfirmTarget = { readonly kind: ConfirmKind; readonly user: ManagedUser }

const keys = {
  reset: { title: 'resetTitle', body: 'resetBody', confirm: 'resetConfirm' },
  deactivate: { title: 'deactivateTitle', body: 'deactivateBody', confirm: 'deactivateConfirm' },
  reactivate: { title: 'reactivateTitle', body: 'reactivateBody', confirm: 'reactivateConfirm' },
  delete: { title: 'deleteTitle', body: 'deleteBody', confirm: 'deleteConfirm' },
} as const

/** The confirmation each row action needs; it says what will happen (who is signed out, what stays) before anything is sent. */
export function UserConfirmDialog({ target, pending, error, onConfirm, onCancel }: {
  target: ConfirmTarget | null
  pending: boolean
  error: ReactNode
  onConfirm: () => void
  onCancel: () => void
}) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  const values = target ? { name: target.user.name, email: target.user.email } : { name: '', email: '' }
  const copy = target ? keys[target.kind] : null
  const idleLabel = copy ? t[copy.confirm] : ''
  return (
    <ConfirmDialog
      open={target !== null}
      tone={target?.kind === 'reactivate' ? 'primary' : 'danger'}
      title={copy ? fillTemplate(t[copy.title], values) : ''}
      description={copy ? fillTemplate(t[copy.body], values) : ''}
      confirmLabel={pending ? t.working : idleLabel}
      cancelLabel={t.confirmCancel}
      pending={pending}
      error={error}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  )
}
