import { useId, useState } from 'react'
import { formatDateTime } from '../../shared/i18n/date'
import { fillTemplate, useLocale } from '../../shared/i18n/locale'
import { useModalDialog } from '../../shared/ui/useModalDialog'
import { usersCopy } from './usersCopy'

type CopyState = 'idle' | 'copied' | 'failed'

/**
 * Shows a temporary password once. It lives only in the props of this mounted dialog: closing unmounts it, and the parent drops its copy.
 * Nothing here writes it to the URL, storage or any cache.
 */
export function TemporaryPasswordDialog({ kind, name, password, expiresAt, onClose }: {
  kind: 'created' | 'reset'; name: string; password: string; expiresAt: string; onClose: () => void
}) {
  const { locale } = useLocale()
  const t = usersCopy[locale]
  const titleId = useId()
  const introId = useId()
  const onceId = useId()
  const [copyState, setCopyState] = useState<CopyState>('idle')

  const [held, setHeld] = useState(false)
  // Escape must not throw away a password nobody has yet: only Close (or a successful copy) does.
  const dialog = useModalDialog(() => {
    if (copyState === 'copied') onClose()
    else setHeld(true)
  })

  async function copy() {
    try {
      await navigator.clipboard.writeText(password)
      setCopyState('copied')
    } catch {
      setCopyState('failed')
    }
  }

  const copyMessages = { idle: '', copied: t.copied, failed: t.copyFailed } as const
  const message = held && copyState !== 'copied' ? t.keepOpen : copyMessages[copyState]
  return (
    <dialog {...dialog} aria-labelledby={titleId} aria-describedby={`${introId} ${onceId}`} className="ws-dialog users-dialog">
      <h2 id={titleId} className="ws-section-title">{kind === 'created' ? t.tempCreatedTitle : t.tempResetTitle}</h2>
      <p id={introId} className="ws-section-note">{fillTemplate(t.tempIntro, { name, expires: formatDateTime(expiresAt) })}</p>
      <label className="users-secret">
        <span>{t.tempLabel}</span>
        <input readOnly value={password} className="ws-field font-mono" translate="no" spellCheck={false} autoComplete="off"
          onFocus={(event) => event.currentTarget.select()} />
      </label>
      <p id={onceId} className="ws-alert users-once"><span className="ws-alert-title">{t.tempOnce}</span></p>
      <output className={`users-copy-state ${copyState === 'failed' || (held && copyState === 'idle') ? 'ws-alert-title' : 'ws-section-note'}`}>{message}</output>
      <div className="ws-dialog-actions">
        <button type="button" className="ws-control" onClick={onClose}>{t.close}</button>
        <button type="button" className="ws-control ws-primary" onClick={() => { void copy() }}>{t.copy}</button>
      </div>
    </dialog>
  )
}
