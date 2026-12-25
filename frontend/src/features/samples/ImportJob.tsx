import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { classifyFailure } from '../../shared/api/client'
import { useLocale } from '../../shared/i18n/locale'
import { RequestAlert } from '../../shared/ui/RequestAlert'
import { StatStrip } from '../../shared/ui/StatStrip'
import { getImportJob, importListKey, isRunning, type ImportJobDetail } from './importApi'
import { importCopy } from './importCopy'
import { ImportFailures, ImportIDs } from './ImportReport'
import { invalidateSampleQueries } from './sampleWrite'

const quickPolls = 5
const quickPollMs = 500
const pollMs = 2000

/** Asks quickly at first, because a small file is saved within a second. */
function useImportJob(id: number, token: string) {
  return useQuery({
    queryKey: ['import-jobs', 'one', id],
    queryFn: ({ signal }) => getImportJob(id, token, signal),
    refetchInterval: ({ state }) => {
      if (!state.data || !isRunning(state.data) || classifyFailure(state.error).kind === 'expired') return false
      return state.dataUpdateCount < quickPolls ? quickPollMs : pollMs
    },
  })
}

/** One import: its progress while it runs, then its result. It takes the focus when it opens. */
export function ImportJob({ id, token, signInAgain }: { id: number; token: string; signInAgain: () => void }) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  const client = useQueryClient()
  const heading = useRef<HTMLHeadingElement>(null)
  const { data, error, isPending, refetch } = useImportJob(id, token)
  const ended = data !== undefined && !isRunning(data)

  useEffect(() => heading.current?.focus(), [])
  useEffect(() => {
    if (!ended) return
    invalidateSampleQueries(client)
    void client.invalidateQueries({ queryKey: importListKey })
  }, [ended, client])

  return (
    <>
      <h2 className="ws-section-title" id="import-result" ref={heading} tabIndex={-1}>{t.result}</h2>
      {isPending && <output className="ws-section-note">{t.jobLoading}</output>}
      {data && <p className="ws-section-note import-filename">{data.filename} · {t.jobNumber} {data.id}</p>}
      {data && (ended ? <JobResult job={data} /> : <JobProgress job={data} />)}
      {error && <RequestAlert error={error} onRetry={() => { void refetch() }} onSignIn={signInAgain} />}
    </>
  )
}

function rowsHandled({ processed_rows, total_rows }: ImportJobDetail, template: string) {
  return template.replace('{done}', String(processed_rows)).replace('{total}', String(total_rows))
}

function JobProgress({ job }: { job: ImportJobDetail }) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  return (
    <>
      <progress className="import-progress" aria-label={t.jobRows} value={job.processed_rows} max={job.total_rows} />
      <output className="import-progress-text">{job.status === 'queued' ? t.jobWaiting : rowsHandled(job, t.jobProgress)}</output>
      <p className="ws-section-note">{t.jobLeave}</p>
    </>
  )
}

function JobStopped({ job }: { job: ImportJobDetail }) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  return (
    <div role="alert" className="import-error">
      <p>{t[stopReason(job.error_code)]}</p>
      <p>{rowsHandled(job, t.jobProgress)}</p>
    </div>
  )
}

function stopReason(code: string | null) {
  if (code === 'INSUFFICIENT_PERMISSION') return 'stoppedPermission'
  return code === 'INVALID_FILE_FORMAT' ? 'stoppedFile' : 'stoppedInternal'
}

function JobResult({ job }: { job: ImportJobDetail }) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  const written = job.created_count + job.overwritten_count + job.updated_count
  return (
    <>
      {job.status === 'failed' && <JobStopped job={job} />}
      <StatStrip stats={[
        { label: t.created, value: job.created_count }, { label: t.overwritten, value: job.overwritten_count },
        { label: t.updated, value: job.updated_count }, { label: t.skipped, value: job.skipped_count },
      ]} />
      {written === 0 && <p className="ws-section-note">{t.noWrites}</p>}
      {written > 0 && (job.failed_rows.length > 0 || job.unmatched_sample_ids.length > 0) && <p className="ws-section-note">{t.partial}</p>}
      {job.failed_rows.some(row => row.code === 'DUPLICATE_REQUIRES_CONFIRMATION') && <p className="ws-section-note">{t.newDuplicates}</p>}
      <ImportIDs ids={job.unmatched_sample_ids} label={t.missing} />
      <ImportFailures rows={job.failed_rows} />
    </>
  )
}
