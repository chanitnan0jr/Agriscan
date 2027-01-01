import { useState } from 'react'
import { Link } from 'react-router'
import { classifyFailure } from '../../shared/api/client'
import { appCopy, useLocale } from '../../shared/i18n/locale'
import { sampleCopy } from './copy'
import { isRunning, type ImportJobDetail } from './importApi'
import { importCopy } from './importCopy'
import { useImportJob } from './useImportJob'

/** Router state of the link back to the import; without it the pop-up opens on an empty form. */
const viewImport = { viewImport: true }

function StatusText({ job, failed }: { job: ImportJobDetail | undefined; failed: boolean }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const i = importCopy[locale]
  if (!job) return <p>{failed ? t.importCheckFailed : i.jobLoading}</p>
  if (isRunning(job)) {
    const rows = i.jobProgress.replace('{done}', String(job.processed_rows)).replace('{total}', String(job.total_rows))
    // Not announced: it changes with every poll.
    const progress = <span aria-live="off">{rows}</span>
    return <p>{t.importRunning} {job.filename} · {job.status === 'queued' ? i.jobWaiting : progress}</p>
  }
  const saved = job.created_count + job.overwritten_count + job.updated_count
  return <p>{job.status === 'failed' ? t.importStopped : t.importDone} {job.filename} · {t.importSaved.replace('{count}', String(saved))}</p>
}

/**
 * The line the Samples page keeps about the import last sent from its pop-up. Stays mounted after a dismissal while the job
 * is still unread or runs, so the list still refreshes when it ends.
 */
export function ImportStatus({ id, token, signInAgain, search, onDismiss }: {
  id: number
  token: string
  signInAgain: () => void
  /** The list filters, kept when the pop-up opens again. */
  search: string
  onDismiss: () => void
}) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const { data, error } = useImportJob(id, token)
  const [hidden, setHidden] = useState(false)
  // Hidden only while the job is known or still unread; a first answer that failed is shown again.
  if (hidden && (data !== undefined || error === null)) return null
  const expired = classifyFailure(error).kind === 'expired'
  function dismiss() {
    if (data ? isRunning(data) : error === null) setHidden(true)
    else onDismiss()
  }

  return (
    <div className="ws-notice samples-import-status" data-tone={data?.status}>
      <div aria-live="polite">
        {(data || !expired) && <StatusText job={data} failed={error !== null} />}
        {expired && <p className="samples-import-problem">{t.expired}</p>}
        {!expired && data && error && <p className="samples-import-problem">{t.importCheckFailed}</p>}
      </div>
      <div className="samples-import-actions">
        {expired && <button type="button" className="ws-control" onClick={signInAgain}>{appCopy[locale].signIn}</button>}
        <Link className="ws-control" to={{ pathname: '/samples/import', search }} state={viewImport}>{t.importView}</Link>
        <button type="button" className="ws-control" onClick={dismiss}>{appCopy[locale].dismiss}</button>
      </div>
    </div>
  )
}
