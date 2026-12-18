import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../../shared/api/client'
import { appCopy, useLocale } from '../../shared/i18n/locale'
import { sampleCopy } from './copy'
import { exportSamples, saveSampleFile, type SampleFileFormat } from './samplesApi'

type ExportState =
  | { status: 'idle' }
  | { status: 'pending'; format: SampleFileFormat }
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
  /** One download button per format; they share a single in-flight request. */
  formats: readonly SampleFileFormat[]
  primary?: boolean
  disabled?: boolean
}

export function SampleExportButton({ criteria, token, signInAgain, formats, primary = false, disabled = false }: ExportButtonProps) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const ongoing = useRef<AbortController | null>(null)
  const [state, setState] = useState<ExportState>({ status: 'idle' })
  useEffect(() => () => ongoing.current?.abort(), [])

  async function download(format: SampleFileFormat) {
    if (ongoing.current) return
    const controller = new AbortController()
    ongoing.current = controller
    setState({ status: 'pending', format })
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(60_000)])
      const { blob, filename } = await exportSamples(criteria, token, signal, format)
      signal.throwIfAborted()
      saveSampleFile(blob, filename)
      setState({ status: 'idle' })
    } catch (error) {
      if (!controller.signal.aborted) setState({ status: 'error', reason: failureReason(error, format) })
    } finally {
      ongoing.current = null
    }
  }

  const pending = state.status === 'pending'
  const labels = { csv: t.exportCsv, xlsx: t.exportXlsx } satisfies Record<SampleFileFormat, string>
  return (
    <div className="samples-export-actions">
      {formats.map((format) => (
        <button key={format} type="button" className={primary ? 'ws-control ws-primary' : 'ws-control'} disabled={pending || disabled}
          aria-busy={pending && state.format === format} onClick={() => { void download(format) }}>
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4" />
          </svg>
          {pending && state.format === format ? t.exporting : labels[format]}
        </button>
      ))}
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
