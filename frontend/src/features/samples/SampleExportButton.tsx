import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../../shared/api/client'
import { appCopy, useLocale } from '../../shared/i18n/locale'
import { sampleCopy } from './copy'
import { exportSamples, type SampleExportFormat } from './samplesApi'

type ExportState =
  | { status: 'idle' | 'pending' }
  | { status: 'error'; reason: 'exportFailed' | 'noMatches' | 'expired' | 'exportDenied' | 'exportXlsxLimit' }

function failureReason(error: unknown, format: SampleExportFormat) {
  if (!(error instanceof ApiError)) return 'exportFailed'
  switch (error.status) {
    case 400: return format === 'xlsx' ? 'exportXlsxLimit' : 'exportFailed'
    case 401: return 'expired'
    case 403: return 'exportDenied'
    case 404: return 'noMatches'
    default: return 'exportFailed'
  }
}

type ExportButtonProps = {
  criteria: URLSearchParams
  token: string
  signInAgain: () => void
  format?: SampleExportFormat
  label: string
}

export function SampleExportButton({ criteria, token, signInAgain, format = 'csv', label }: ExportButtonProps) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const ongoing = useRef<AbortController | null>(null)
  const [state, setState] = useState<ExportState>({ status: 'idle' })
  useEffect(() => () => ongoing.current?.abort(), [])

  async function download() {
    if (ongoing.current) return
    const controller = new AbortController()
    ongoing.current = controller
    setState({ status: 'pending' })
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(60_000)])
      const { blob, filename } = await exportSamples(criteria, token, signal, format)
      signal.throwIfAborted()
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = filename
      try {
        anchor.click()
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      }
      setState({ status: 'idle' })
    } catch (error) {
      if (!controller.signal.aborted) setState({ status: 'error', reason: failureReason(error, format) })
    } finally {
      ongoing.current = null
    }
  }

  return (
    <div>
      <button type="button" className="samples-control" disabled={state.status === 'pending'} onClick={() => { void download() }}>
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4" />
        </svg>
        {state.status === 'pending' ? t.exporting : label}
      </button>
      {state.status === 'error' && (
        <div role="alert" className="mt-2 text-sm text-danger">
          <p>{state.reason === 'exportDenied' ? appCopy[locale].exportDenied : t[state.reason]}</p>
          {state.reason === 'expired' && (
            <button type="button" onClick={signInAgain} className="mt-2 cursor-pointer font-semibold underline">{appCopy[locale].signIn}</button>
          )}
        </div>
      )}
    </div>
  )
}
