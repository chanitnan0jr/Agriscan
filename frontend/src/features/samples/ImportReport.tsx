import { useState } from 'react'
import { useLocale } from '../../shared/i18n/locale'
import type { FailedRow } from './importApi'
import { importCopy } from './importCopy'
import { failureReportCsv } from './importDownload'
import { failureReason } from './importReason'
import { saveSampleFile } from './samplesApi'

const pageSize = 25

function Paging({ page, count, onChange }: { page: number; count: number; onChange: (page: number) => void }) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  const pages = Math.ceil(count / pageSize)
  if (pages <= 1) return null
  return (
    <div className="ws-pagination">
      <button type="button" className="ws-control" disabled={page === 0} onClick={() => onChange(page - 1)}>{t.prev}</button>
      <output className="ws-current-page">{page + 1} / {pages}</output>
      <button type="button" className="ws-control" disabled={page + 1 >= pages} onClick={() => onChange(page + 1)}>{t.next}</button>
    </div>
  )
}

export function ImportIDs({ ids, label }: { ids: string[]; label: string }) {
  const [page, setPage] = useState(0)
  if (!ids.length) return null
  return (
    <details className="import-diagnostics" open>
      <summary>{label} ({ids.length})</summary>
      <ul className="import-id-list" aria-label={label}>
        {ids.slice(page * pageSize, (page + 1) * pageSize).map(id => <li key={id}>{id}</li>)}
      </ul>
      <Paging page={page} count={ids.length} onChange={setPage} />
    </details>
  )
}

function FailureTable({ rows, caption }: { rows: FailedRow[]; caption: string }) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  return (
    <div className="ws-table-frame">
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- The scroll region needs keyboard access. */}
      <section className="ws-table-scroll" tabIndex={0} aria-label={caption}>
        <table className="ws-table">
          <caption className="sr-only">{caption}</caption>
          <thead><tr><th scope="col">{t.row}</th><th scope="col">{t.id}</th><th scope="col">{t.reason}</th></tr></thead>
          <tbody>
            {rows.map(row => (
              <tr key={row.row_number}>
                <th scope="row">{row.row_number}</th><td>{row.sample_id || '—'}</td><td className="import-reason">{failureReason(row, locale)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  )
}

export function ImportFailures({ rows }: { rows: FailedRow[] }) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  const [page, setPage] = useState(0)
  if (!rows.length) return null
  return (
    <details className="import-diagnostics" open>
      <summary>{t.failed} ({rows.length})</summary>
      <FailureTable rows={rows.slice(page * pageSize, (page + 1) * pageSize)} caption={t.failed} />
      <Paging page={page} count={rows.length} onChange={setPage} />
      <ReportDownload rows={rows} />
    </details>
  )
}

function ReportDownload({ rows }: { rows: FailedRow[] }) {
  const { locale } = useLocale()
  const t = importCopy[locale]
  function download() {
    const csv = new Blob([failureReportCsv(rows, locale)], { type: 'text/csv;charset=utf-8' })
    saveSampleFile(csv, 'agriscan-import-errors.csv')
  }
  return (
    <div className="import-report-download">
      <button type="button" className="ws-control" onClick={download}>{t.downloadReport}</button>
      <p className="ws-section-note">{t.reportHelp}</p>
    </div>
  )
}
