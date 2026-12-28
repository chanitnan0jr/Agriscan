import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { isAccessRejected } from '../../shared/api/client'
import { formatDateTime } from '../../shared/i18n/date'
import { useLocale } from '../../shared/i18n/locale'
import { RequestAlert } from '../../shared/ui/RequestAlert'
import { importListKey, isRunning, jobPollMs, listImportJobs, type ImportJob, type ImportJobStatus } from './importApi'
import { importCopy } from './importCopy'

const statusLabels = { queued: 'queued', processing: 'processing', completed: 'completed', failed: 'stopped' } as const satisfies Record<ImportJobStatus, string>
const statusTones = { queued: 'pending', processing: 'in_progress', completed: 'completed', failed: 'flagged' } as const satisfies Record<ImportJobStatus, string>

type RowProps = { showPerson: boolean; onOpen: (job: ImportJob) => void }

function JobRow({ job, showPerson, onOpen }: RowProps & { job: ImportJob }) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  const progress = job.status === 'processing' ? ` ${job.processed_rows} / ${job.total_rows}` : ''
  const about = [`${t.number} ${job.id}`, t[job.mode], showPerson ? job.user_name : null].filter(Boolean).join(' · ')
  return (
    <tr>
      <th scope="row" className="import-history-file">{job.filename}<span className="import-history-about">{about}</span></th>
      <td><span className="ws-status" data-tone={statusTones[job.status]}><i aria-hidden="true" />{t[statusLabels[job.status]]}{progress}</span></td>
      <td>{job.created_count + job.overwritten_count + job.updated_count}</td>
      <td>{job.failed_count + job.unmatched_count}</td>
      <td className="import-history-time">{formatDateTime(job.created_at)}</td>
      <td><button type="button" className="ws-control" aria-label={`${t.open} ${job.filename} (${job.id})`} onClick={() => onOpen(job)}>{t.open}</button></td>
    </tr>
  )
}

function JobTable({ jobs, busy, ...row }: RowProps & { jobs: ImportJob[]; busy: boolean }) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- The scroll region needs keyboard access.
    <section className="ws-table-scroll" tabIndex={0} aria-label={t.recent} aria-busy={busy}>
      <table className="ws-table import-history">
        <caption className="sr-only">{t.recent}</caption>
        <thead>
          <tr>
            <th scope="col">{t.filename}</th><th scope="col">{t.status}</th><th scope="col">{t.saved}</th>
            <th scope="col">{t.problems}</th><th scope="col">{t.started}</th><th scope="col"><span className="sr-only">{t.open}</span></th>
          </tr>
        </thead>
        <tbody>{jobs.map(job => <JobRow key={job.id} job={job} {...row} />)}</tbody>
      </table>
    </section>
  )
}

/** Earlier imports, newest first: the account's own, or the whole lab's for those who may import results for it (`showPerson`). It takes the focus when it opens. */
export function ImportHistory({ token, signInAgain, ...row }: RowProps & { token: string; signInAgain: () => void }) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  // The ids that the older pages start below; empty on the newest page.
  const [starts, setStarts] = useState<number[]>([])
  const before = starts.at(-1) ?? null
  const { data: cached, error, isPending, isPlaceholderData, refetch } = useQuery({
    queryKey: [...importListKey, before],
    queryFn: ({ signal }) => listImportJobs(before, token, signal),
    placeholderData: keepPreviousData,
    refetchInterval: ({ state }) => (state.data?.items.some(isRunning) ? jobPollMs : false),
  })
  // A failed reload keeps the list, unless it says the access is gone: then the paging goes too, as cached pages would bring rows back.
  const rejected = isAccessRejected(error)
  const data = rejected ? undefined : cached
  const jobs = data?.items ?? []
  const next = data?.next_before ?? null
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  return (
    <section className="import-stage" aria-labelledby="import-recent">
      <h3 className="ws-section-title" id="import-recent" ref={heading} tabIndex={-1}>{t.recent}</h3>
      {isPending && <output className="ws-section-note">{t.recentLoading}</output>}
      {error && <RequestAlert error={error} onRetry={() => { void refetch() }} onSignIn={signInAgain} />}
      {data?.items.length === 0 && <p className="ws-section-note">{t.recentEmpty}</p>}
      {/* An older page that failed has no rows, but still the way back. */}
      {!rejected && (jobs.length > 0 || before !== null) && (
        <div className="ws-table-frame">
          {jobs.length > 0 && <JobTable jobs={jobs} busy={isPlaceholderData} {...row} />}
          {(before !== null || next !== null || isPlaceholderData) && (
            <div className="ws-pagination">
              <button type="button" className="ws-control" disabled={before === null} onClick={() => setStarts(prev => prev.slice(0, -1))}>{t.prev}</button>
              <output className="min-w-0 flex-1 truncate text-center">{isPlaceholderData && t.recentLoading}</output>
              <button type="button" className="ws-control" disabled={next === null}
                onClick={next === null || isPlaceholderData ? undefined : () => setStarts(prev => [...prev, next])}>{t.next}</button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
