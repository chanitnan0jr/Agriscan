import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../../shared/api/client'
import { appCopy, useLocale } from '../../shared/i18n/locale'
import { sampleCopy } from './copy'
import { exportSamples, saveSampleFile, type SampleFileFormat } from './samplesApi'

type ExportState =
  | { status: 'idle' }
  | { status: 'pending' }
  | { status: 'saved'; filename: string }
  | { status: 'error'; reason: 'exportFailed' | 'noMatches' | 'expired' | 'exportDenied' | 'exportXlsxLimit' }

function failureReason(error: unknown, format: SampleFileFormat) {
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
  format: SampleFileFormat
  disabled?: boolean
}

export function SampleExportButton({ criteria, token, signInAgain, format, disabled = false }: ExportButtonProps) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const ongoing = useRef<AbortController | null>(null)
  const [state, setState] = useState<ExportState>({ status: 'idle' })
  useEffect(() => () => ongoing.current?.abort(), [])
  const query = criteria.toString()
  const [seen, setSeen] = useState({ format, query })
  // A result belongs to the choice it was about. A running download is not a result yet: it goes on and still reports at its end.
  if (seen.format !== format || seen.query !== query) {
    setSeen({ format, query })
    if (state.status !== 'pending') setState({ status: 'idle' })
  }

  async function download() {
    if (ongoing.current) return
    const controller = new AbortController()
    ongoing.current = controller
    setState({ status: 'pending' })
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(60_000)])
      const { blob, filename } = await exportSamples(criteria, token, signal, format)
      signal.throwIfAborted()
      saveSampleFile(blob, filename)
      setState({ status: 'saved', filename })
    } catch (error) {
      if (!controller.signal.aborted) setState({ status: 'error', reason: failureReason(error, format) })
    } finally {
      ongoing.current = null
    }
  }

  const pending = state.status === 'pending'
  const label = format === 'csv' ? t.exportCsv : t.exportXlsx
  return (
    <div className="samples-export-actions">
      <button type="button" className="ws-control ws-primary" disabled={pending || disabled} aria-busy={pending} onClick={() => { void download() }}>
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4" />
        </svg>
        {pending ? t.exporting : label}
      </button>
      <output className="samples-export-saved">{state.status === 'saved' && `${t.exportSaved} ${state.filename}`}</output>
      {state.status === 'error' && (
        <div role="alert" className="samples-export-error">
          <p>{state.reason === 'exportDenied' ? appCopy[locale].exportDenied : t[state.reason]}</p>
          {state.reason === 'expired' && (
            <button type="button" onClick={signInAgain} className="mt-2 cursor-pointer font-semibold underline">{appCopy[locale].signIn}</button>
          )}
        </div>
      )}
    </div>
  )
}
