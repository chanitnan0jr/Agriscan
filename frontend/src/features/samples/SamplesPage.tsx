import { useMemo, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, Navigate, useOutletContext, useSearchParams } from 'react-router'
import { useLocale } from '../../shared/i18n/locale'
import { sampleCopy, sortCopy, statusCopy } from './copy'
import { clearedSampleFilters, defaultSampleSort, parseSampleCriteria, sampleDetailUrl, sampleFilterFields, samplePageSizes, sampleSortColumns, samplesUrl, type SampleSortColumn } from './sampleCriteria'
import { SampleDisclosure } from './SampleDisclosure'
import { SampleError } from './SampleError'
import { SampleFilters } from './SampleFilters'
import { SampleExportButton } from './SampleExportButton'
import type { SamplesOutletContext } from './SamplesBoundary'
import { listSampleLocations, listSamples, type SampleSummary } from './samplesApi'
import './Samples.css'

const emptyCriteria = new URLSearchParams()

const tableColumns = [
  { label: 'id', sortable: true },
  { label: 'status', sortable: false },
  { label: 'commodity', sortable: false },
  { label: 'province', sortable: false },
  { label: 'collected', sortable: true },
  { label: 'received', sortable: true },
  { label: 'tested', sortable: false },
  { label: 'positive', sortable: false },
] as const

const sortArrows = {
  ascending: 'M12 19V5m-5 5 5-5 5 5',
  descending: 'M12 5v14m-5-5 5 5 5-5',
  none: 'M8 19V5m-4 4 4-4 4 4m4-4v14m-4-4 4 4 4-4',
}

type PageStats = {
  readonly total: number
  readonly completed: number
  readonly inQueue: number
  readonly flagged: number
}

function Icon({ className, children }: { className: string; children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  )
}

function summarizePage(rows: readonly SampleSummary[], total: number): PageStats {
  let completed = 0
  let inQueue = 0
  let flagged = 0
  for (const row of rows) {
    if (row.status === 'completed') completed += 1
    else if (row.status === 'flagged') flagged += 1
    else inQueue += 1
  }
  return { total, completed, inQueue, flagged }
}

function pageUrl(criteria: URLSearchParams, page: number) {
  const next = new URLSearchParams(criteria)
  if (page === 1) next.delete('page')
  else next.set('page', String(page))
  return samplesUrl(next)
}

type Column = (typeof tableColumns)[number]
type ColumnId = Column['label']
const columnPreferences = 'agriscan.samples.hidden-columns'

function readHiddenColumns(): ReadonlySet<string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(columnPreferences) ?? '[]')
    return new Set(Array.isArray(saved) ? saved.filter((value) => typeof value === 'string') : [])
  } catch {
    return new Set()
  }
}

function SummaryStrip({ stats }: { stats: PageStats | null }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const labels = [t.count, statusCopy[locale].completed, t.statInQueue, statusCopy[locale].flagged]
  const values = [stats?.total, stats?.completed, stats?.inQueue, stats?.flagged]

  return (
    <div className="samples-summary">
      <dl aria-describedby="sample-count-scope">
        {labels.map((label, index) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{values[index] ?? '—'}</dd>
          </div>
        ))}
      </dl>
      <p id="sample-count-scope">{t.onThisPage}</p>
    </div>
  )
}

function StatusTabs({ criteria }: { criteria: URLSearchParams }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const st = statusCopy[locale]
  const selected = criteria.get('status')
  const items = [
    { value: '', label: t.allSamples },
    { value: 'completed', label: st.completed },
    { value: 'in_analysis', label: t.statInQueue },
    { value: 'flagged', label: st.flagged },
  ]
  return (
    <nav aria-label={t.status} className="samples-tabs">
      {items.map(({ value, label }) => {
        const next = new URLSearchParams(criteria)
        next.delete('page')
        if (value) next.set('status', value)
        else next.delete('status')
        const active = value === (selected ?? '')
        return (
          <Link key={value} to={samplesUrl(next)} aria-current={active ? 'page' : undefined}>
            {label}
          </Link>
        )
      })}
    </nav>
  )
}

function CustomizeColumns({ hidden, onChange }: { hidden: ReadonlySet<string>; onChange: (next: ReadonlySet<string>) => void }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const [search, setSearch] = useState('')
  const matches = tableColumns.filter(({ label }) => t[label].toLocaleLowerCase(locale).includes(search.trim().toLocaleLowerCase(locale)))
  function toggle(column: ColumnId) {
    const next = new Set(hidden)
    if (next.has(column)) next.delete(column)
    else next.add(column)
    onChange(next)
  }

  return (
    <SampleDisclosure label={t.customize} className="samples-customize">
      <input type="search" aria-label={t.columnSearch} placeholder={t.columnSearch} className="sample-field mb-3" value={search}
        onChange={(event) => setSearch(event.currentTarget.value)} />
      <fieldset className="grid gap-1">
        <legend className="mb-1 text-xs text-muted">{t.columns}</legend>
        {matches.length === 0 && <p className="text-sm text-muted">{t.noColumns}</p>}
        {matches.map(({ label }) => (
          <label key={label} className="samples-column-toggle">
            <span>{t[label]}</span>
            <input type="checkbox" role="switch" aria-checked={label === 'id' || !hidden.has(label)} checked={label === 'id' || !hidden.has(label)} disabled={label === 'id'} onChange={() => toggle(label)} />
          </label>
        ))}
      </fieldset>
      <button type="button" className="mt-3 cursor-pointer text-xs font-semibold text-brand hover:underline" onClick={() => onChange(new Set())}>{t.resetColumns}</button>
    </SampleDisclosure>
  )
}

function SampleRow({ row, criteria, updating, columns }: {
  row: SampleSummary; criteria: URLSearchParams; updating: boolean; columns: readonly Column[]
}) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const detail = sampleDetailUrl(row.sample_id, criteria)
  const values: Record<ColumnId, ReactNode> = {
    id: row.sample_id,
    commodity: row.sub_type,
    province: row.province,
    collected: row.collection_date ?? t.unspecified,
    received: <time dateTime={row.received_at}>{row.received_at.slice(0, 10)}</time>,
    status: <span className="samples-table-status" data-tone={row.status}><i aria-hidden="true" />{statusCopy[locale][row.status]}</span>,
    tested: row.tested_toxin_count,
    positive: <span className={row.positive_toxin_count > 0 ? 'font-semibold text-danger' : undefined}>{row.positive_toxin_count}</span>,
  }

  return (
    <tr>
      {columns.map(({ label }) => label === 'id'
        ? <th key={label} scope="row">{updating ? values.id : <Link to={detail} className="samples-record">{values.id}</Link>}</th>
        : <td key={label}>{values[label]}</td>)}
      <td className="samples-actions-cell">
        {!updating && (
          <Link to={detail} className="samples-control samples-view-details" aria-label={`${t.viewDetails} · ${row.sample_id}`} title={t.viewDetails}>
            <Icon className="size-4"><path d="M5 12h14m-6-6 6 6-6 6" /></Icon>
          </Link>
        )}
      </td>
    </tr>
  )
}

function SortHeader({ column, criteria }: { column: SampleSortColumn; criteria: URLSearchParams }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const [ascending, descending] = sampleSortColumns[column]
  const sort = criteria.get('sort') ?? defaultSampleSort
  const isAscending = sort === ascending
  const direction = isAscending ? 'ascending' : 'descending'
  const isActive = isAscending || sort === descending
  const next = new URLSearchParams(criteria)
  const nextSort = isAscending ? descending : ascending
  next.delete('page')
  if (nextSort === defaultSampleSort) next.delete('sort')
  else next.set('sort', nextSort)

  return (
    <th scope="col" aria-label={t[column]} aria-sort={isActive ? direction : undefined} className="samples-sort">
      <Link
        to={samplesUrl(next)}
        aria-label={`${t.sort} · ${sortCopy[locale][nextSort]}`}
        className="inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap hover:text-brand focus-visible:text-brand"
      >
        {t[column]}
        <Icon className={isActive ? 'size-3.5 text-brand' : 'size-3.5 opacity-55'}>
          <path d={sortArrows[isActive ? direction : 'none']} />
        </Icon>
      </Link>
    </th>
  )
}

function SamplesPagination({ criteria, page, pages, pageSize, total, shown, updating, onSize }: {
  criteria: URLSearchParams; page: number; pages: number; pageSize: number; total: number
  shown: number; updating: boolean; onSize: (size: string) => void
}) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const offset = (page - 1) * pageSize
  return (
    <nav aria-label={t.page} className="samples-pagination">
      <output>{updating ? t.updating : `${offset + 1}–${offset + shown} ${t.rangeOf} ${total} ${t.count.toLocaleLowerCase(locale)}`}</output>
      <div className="flex flex-wrap items-center gap-2">
        {!updating && page > 1 && <Link className="samples-control" to={pageUrl(criteria, page - 1)}>{t.previous}</Link>}
        <span className="samples-current-page" aria-current="page">{t.page} {page} / {pages}</span>
        {!updating && page < pages && <Link className="samples-control" to={pageUrl(criteria, page + 1)}>{t.next}</Link>}
        <label className="flex items-center gap-2">
          <span className="sr-only">{t.perPage}</span>
          <select className="samples-control" value={pageSize} onChange={(event) => onSize(event.currentTarget.value)}>
            {samplePageSizes.map((size) => <option key={size} value={size}>{size} · {t.perPage}</option>)}
          </select>
        </label>
      </div>
    </nav>
  )
}

function SamplesTable({ rows, criteria, total, page, pages, pageSize, updating, columns, onSize }: {
  rows: SampleSummary[]; criteria: URLSearchParams; total: number; page: number; pages: number; pageSize: number
  updating: boolean; columns: readonly Column[]; onSize: (size: string) => void
}) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  return (
    <div className="samples-table-frame">
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard users can scroll the table. */}
      <section className="samples-table-scroll" aria-label={t.title} aria-busy={updating} tabIndex={0}>
        <table className="samples-table">
          <caption className="sr-only">{t.title}</caption>
          <thead>
            <tr>
              {columns.map(({ label, sortable }) => sortable
                ? <SortHeader key={label} column={label} criteria={criteria} />
                : <th key={label} scope="col">{t[label]}</th>)}
              <th scope="col">{t.actions}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => <SampleRow key={row.sample_id} row={row} criteria={criteria} updating={updating} columns={columns} />)}
          </tbody>
        </table>
      </section>
      <SamplesPagination criteria={criteria} page={page} pages={pages} pageSize={pageSize} total={total}
        shown={rows.length} updating={updating} onSize={onSize} />
    </div>
  )
}

function EmptyState({ filtered, criteria }: { filtered: boolean; criteria: URLSearchParams }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]

  return (
    <div className="rounded-2xl border border-brand/15 bg-surface px-6 py-12 text-center shadow-card">
      <span className="mx-auto flex size-12 items-center justify-center rounded-2xl border border-brand/15 bg-brand/8 text-brand">
        <Icon className="size-5"><path d="M9 3h6m-5 0v7l-5 8a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-8V3M8 15h8" /></Icon>
      </span>
      <output className="mt-4 block text-base font-bold text-editorial">{filtered ? t.noMatches : t.empty}</output>
      {filtered && (
        <Link to={samplesUrl(clearedSampleFilters(criteria))} className="samples-control mt-4">
          {t.resetFilters}
        </Link>
      )}
    </div>
  )
}

export default function SamplesPage() {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const { token, signInAgain, scope, canExport, canCreate, canUpdate } = useOutletContext<SamplesOutletContext>()
  const [current, setCurrent] = useSearchParams()
  const [hiddenColumns, setHiddenColumns] = useState(readHiddenColumns)
  const columns = tableColumns.filter(({ label }) => label === 'id' || !hiddenColumns.has(label))

  function customizeColumns(next: ReadonlySet<string>) {
    setHiddenColumns(next)
    try {
      localStorage.setItem(columnPreferences, JSON.stringify([...next]))
    } catch {
      // Session state still works when storage is unavailable.
    }
  }

  function changePageSize(size: string) {
    const next = new URLSearchParams(query)
    next.delete('page')
    if (size === '25') next.delete('page_size')
    else next.set('page_size', size)
    setCurrent(next)
  }
  const criteria = useMemo(() => parseSampleCriteria(current), [current])
  const query = criteria ? criteria.toString() : ''
  const result = useQuery({
    queryKey: ['sample-list', scope, query],
    queryFn: ({ signal }) => listSamples(query, token, signal),
    enabled: criteria !== null,
    placeholderData: (previous, source) => source?.queryKey[1] === scope ? previous : undefined,
  })
  const locations = useQuery({
    queryKey: ['sample-locations', scope],
    queryFn: ({ signal }) => listSampleLocations(token, signal),
  })

  const stats = criteria && result.isSuccess && !result.isPlaceholderData ? summarizePage(result.data.data, result.data.total) : null
  const filtered = criteria !== null && sampleFilterFields.some((field) => criteria.has(field))

  let body: ReactNode
  if (!criteria) {
    body = (
      <p role="alert" className="flex items-center gap-2.5 rounded-2xl border border-danger/25 bg-danger/8 p-5 text-sm font-semibold text-danger shadow-card">
        <Icon className="size-5 shrink-0"><circle cx="12" cy="12" r="9" /><path d="M12 8v4m0 4h.01" /></Icon>
        {t.invalidFilters}
      </p>
    )
  } else if (result.isPending || (result.isPlaceholderData && result.data.total === 0)) {
    body = (
      <div className="flex items-center justify-center gap-3 rounded-2xl border border-brand/15 bg-surface px-6 py-12 shadow-card">
        <Icon className="sample-spinner size-5 text-brand"><path d="M21 12a9 9 0 1 1-6.2-8.56" /></Icon>
        <output className="text-sm font-semibold text-muted">{t.loading}</output>
      </div>
    )
  } else if (result.isError) {
    body = <SampleError error={result.error} onRetry={() => { void result.refetch() }} onSignIn={signInAgain} />
  } else {
    const { data, total, page, page_size } = result.data
    const pages = Math.max(1, Math.ceil(total / page_size))
    if (!result.isPlaceholderData && total !== 0 && page > pages) return <Navigate to={pageUrl(criteria, pages)} replace />
    body = total === 0
      ? <EmptyState filtered={filtered} criteria={criteria} />
      : <SamplesTable rows={data} criteria={criteria} total={total} page={page} pages={pages} pageSize={page_size}
        updating={result.isPlaceholderData} columns={columns} onSize={changePageSize} />
  }

  return (
    <section className="samples-workspace">
      <header className="samples-page-heading samples-list-heading">
        <div>
          <div className="samples-title">
            <h1>{t.title}</h1>
            <span className="samples-scope">{scope === 'lab_all_samples' ? t.scopeAll : t.scopeOwn}</span>
          </div>
          <p>{t.subtitle}</p>
        </div>
        <div className="samples-header-actions">
          {(canCreate || canUpdate) && (
            <Link to={{ pathname: '/samples/import', search: query }} state={{ fromSamples: true }} className="samples-control samples-primary">
              {t.importData}
            </Link>
          )}
          {canExport && criteria && (
            <SampleDisclosure label={t.export} className="samples-export-menu">
              <SampleExportButton criteria={criteria} token={token} signInAgain={signInAgain} label={t.exportCsv} />
              <Link to={{ pathname: '/samples/export', search: query }} className="samples-control">{t.exportOptions}</Link>
            </SampleDisclosure>
          )}
        </div>
      </header>
      <SummaryStrip stats={stats} />
      <SampleFilters
        criteria={criteria ?? emptyCriteria}
        onChange={(next, replace) => setCurrent(next, { replace, state: { sampleFilterUpdate: true } })}
        options={locations.isSuccess ? { status: 'ready', locations: locations.data } : locations.isError
          ? { status: 'error', retry: () => { void locations.refetch() } }
          : { status: 'pending' }}
      />
      <div className="samples-results-bar">
        <StatusTabs criteria={criteria ?? emptyCriteria} />
        <p className="samples-scroll-hint">{t.scrollTable}</p>
        <CustomizeColumns hidden={hiddenColumns} onChange={customizeColumns} />
      </div>
      {body}
    </section>
  )
}
