import { useState } from 'react'
import { useLocale } from '../../shared/i18n/locale'
import { apiCopy } from './apiCopy'

/** An example value as JSON, with a button that copies it. */
export function ApiExample({ value, label }: { value: unknown; label: string }) {
  const { locale } = useLocale()
  const t = apiCopy[locale]
  const [result, setResult] = useState<'idle' | 'copied' | 'copyFailed'>('idle')
  const json = JSON.stringify(value, null, 2)

  async function copy() {
    try {
      await navigator.clipboard.writeText(json)
      setResult('copied')
    } catch {
      setResult('copyFailed')
    }
  }

  return (
    <figure className="api-example">
      <figcaption>
        <span>{t.example}</span>
        <button type="button" className="ws-control" aria-label={`${t.copy}: ${label}`} onClick={() => void copy()}>{t.copy}</button>
      </figcaption>
      <output className="ws-section-note">{result === 'idle' ? '' : t[result]}</output>
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard users can scroll long examples. */}
      <pre tabIndex={0} aria-label={label}>{json}</pre>
    </figure>
  )
}
