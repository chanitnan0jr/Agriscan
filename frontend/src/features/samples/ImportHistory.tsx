import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { formatDateTime } from '../../shared/i18n/date'
import { useLocale } from '../../shared/i18n/locale'
import { RequestAlert } from '../../shared/ui/RequestAlert'
import { importListKey, isRunning, listImportJobs, type ImportJob, type ImportJobStatus } from './importApi'
import { importCopy } from './importCopy'

const pollMs = 5000
const statusLabels = { queued: 'queued', processing: 'processing', completed: 'completed', failed: 'stopped' } as const satisfies Record<ImportJobStatus, string>
const statusTones = { queued: 'pending', processing: 'in_progress', completed: 'completed', failed: 'flagged' } as const satisfies Record<ImportJobStatus, string>

type RowProps = { showPerson: boolean; disabled: boolean; onOpen: (id: number) => void }

function JobRow({ job, showPerson, disabled, onOpen }: RowProps & { job: ImportJob }) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  const progress = job.status === 'processing' ? ` ${job.processed_rows} / ${job.total_rows}` : ''
  return (
    <tr>
      <th scope="row">{job.id}</th>
      <td className="import-history-file">{job.filename}</td>
      <td>{t[job.mode]}</td>
      <td><span className="ws-status" data-tone={statusTones[job.status]}><i aria-hidden="true" />{t[statusLabels[job.status]]}{progress}</span></td>
      <td>{job.created_count + job.overwritten_count + job.updated_count}</td>
      <td>{job.failed_count + job.unmatched_count}</td>
      {showPerson && <td>{job.user_name ?? '—'}</td>}
      <td className="import-history-time">{formatDateTime(job.created_at)}</td>
      <td><button type="button" className="ws-control" disabled={disabled} aria-label={`${t.open} ${job.filename} (${job.id})`} onClick={() => onOpen(job.id)}>{t.open}</button></td>
    </tr>
  )
}

function JobTable({ jobs, ...row }: RowProps & { jobs: ImportJob[] }) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- The scroll region needs keyboard access.
    <section className="ws-table-scroll" tabIndex={0} aria-label={t.recent}>
      <table className="ws-table">
        <caption className="sr-only">{t.recent}</caption>
        <thead>
          <tr>
            <th scope="col">{t.number}</th><th scope="col">{t.filename}</th><th scope="col">{t.mode}</th><th scope="col">{t.status}</th>
            <th scope="col">{t.saved}</th><th scope="col">{t.problems}</th>{row.showPerson && <th scope="col">{t.person}</th>}
            <th scope="col">{t.started}</th><th scope="col"><span className="sr-only">{t.open}</span></th>
          </tr>
        </thead>
        <tbody>{jobs.map(job => <JobRow key={job.id} job={job} {...row} />)}</tbody>
      </table>
    </section>
  )
}

/** Earlier imports, newest first: the account's own, or everyone's for an administrator (`showPerson`). */
export function ImportHistory({ token, signInAgain, ...row }: RowProps & { token: string; signInAgain: () => void }) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  // The ids that the older pages start below; empty on the newest page.
  const [starts, setStarts] = useState<number[]>([])
  const before = starts.at(-1) ?? null
  const { data, error, isPending, refetch } = useQuery({
    queryKey: [...importListKey, before],
    queryFn: ({ signal }) => listImportJobs(before, token, signal),
    placeholderData: keepPreviousData,
    refetchInterval: ({ state }) => (state.data?.items.some(isRunning) ? pollMs : false),
  })
  const next = data?.next_before ?? null
  return (
    <section className="ws-surface ws-surface-body import-stage" aria-labelledby="import-recent">
      <h2 className="ws-section-title" id="import-recent">{t.recent}</h2>
      {isPending && <output className="ws-section-note">{t.recentLoading}</output>}
      {error && <RequestAlert error={error} onRetry={() => { void refetch() }} onSignIn={signInAgain} />}
      {data?.items.length === 0 && <p className="ws-section-note">{t.recentEmpty}</p>}
      {data && data.items.length > 0 && (
        <div className="ws-table-frame">
          <JobTable jobs={data.items} {...row} />
          {(before !== null || next !== null) && (
            <div className="ws-pagination">
              <button type="button" className="ws-control" disabled={before === null} onClick={() => setStarts(prev => prev.slice(0, -1))}>{t.prev}</button>
              <button type="button" className="ws-control" disabled={next === null}
                onClick={next === null ? undefined : () => setStarts(prev => [...prev, next])}>{t.next}</button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
