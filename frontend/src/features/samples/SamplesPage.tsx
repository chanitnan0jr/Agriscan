import { AlertTriangle, Check, CheckCircle2, CircleMinus, Clock, Download, Eye, Flag, MoreHorizontal, PawPrint, Pencil, Plus, RefreshCw, Settings, Utensils, type LucideIcon } from 'lucide-react'
import { lazy, Suspense, useMemo, useState, type ComponentProps, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, Navigate, useLocation, useMatch, useNavigate, useOutletContext, useSearchParams } from 'react-router'
import { formatDate } from '../../shared/i18n/date'
import { useLocale } from '../../shared/i18n/locale'
import { stateLabel } from '../../shared/i18n/sampleLabels'
import { foodCopy, sampleCopy, sortCopy, statusCopy } from './copy'
import { processCopy } from './processCopy'
import { clearedSampleFilters, defaultSampleSort, parseSampleCriteria, readSampleID, sampleDetailUrl, sampleEditUrl, sampleExportUrl, sampleFilterFields, samplePageSizes, sampleSortColumns, sampleStatusUrl, samplesUrl, type SampleSortColumn } from './sampleCriteria'
import { Disclosure } from '../../shared/ui/Disclosure'
import { formCopy } from './formCopy'
import { SampleError } from './SampleError'
import { SampleFilters } from './SampleFilters'
import { SampleKpis, type SampleKpiStats } from './SampleKpis'
import { SampleNotice } from './SampleNotice'
import { BulkDeleteHeadCell, BulkDeleteNotice, BulkDeleteProvider, BulkDeleteRowCell, BulkDeleteTools } from './BulkDeleteSamples'
import { canEditSample } from './sampleWrite'
import { ImportStatus } from './ImportStatus'
import { SampleExportDialog } from './SampleExportDialog'
import type { SamplesOutletContext } from './SamplesBoundary'
import { listSampleFilterOptions, listSamples, type SampleSummary } from './samplesApi'
import './Samples.css'
import { PageHeading } from '../../shared/ui/PageHeading'

const ImportDialog = lazy(() => import('./ImportDialog'))

const emptyCriteria = new URLSearchParams()

const tableColumns = [
  { label: 'id', sortable: true },
  { label: 'foodFeed', sortable: true },
  { label: 'province', sortable: true },
  { label: 'region', sortable: true },
  { label: 'district', sortable: true },
  { label: 'collected', sortable: true },
  { label: 'received', sortable: true },
  { label: 'status', sortable: true },
  { label: 'toxins', sortable: false },
  { label: 'risk', sortable: false },
  { label: 'tested', sortable: false },
  { label: 'positive', sortable: false },
  { label: 'recordedBy', sortable: false },
] as const

const defaultHiddenColumns: readonly string[] = ['region', 'district', 'received', 'tested', 'positive', 'recordedBy']

const riskLabels = { positive: 'riskPositive', zero: 'riskNotDetected', pending: 'riskNoResults' } as const
const riskIcons: Record<keyof typeof riskLabels, LucideIcon> = {
  positive: AlertTriangle,
  zero: CheckCircle2,
  pending: CircleMinus,
}
const statusIcons: Record<SampleSummary['status'], LucideIcon> = {
  completed: Check,
  pending: Clock,
  in_progress: RefreshCw,
  flagged: Flag,
}

function riskTone(row: SampleSummary): keyof typeof riskLabels {
  if (row.positive_toxin_count > 0) return 'positive'
  return row.tested_toxin_count > 0 ? 'zero' : 'pending'
}

const sortArrows = {
  ascending: 'M12 19V5m-5 5 5-5 5 5',
  descending: 'M12 5v14m-5-5 5 5 5-5',
  none: 'M8 19V5m-4 4 4-4 4 4m4-4v14m-4-4 4 4 4-4',
}

function Icon({ className, children }: { className: string; children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  )
}

function pageCriteria(criteria: URLSearchParams, page: number) {
  const next = new URLSearchParams(criteria)
  if (page === 1) next.delete('page')
  else next.set('page', String(page))
  return next
}

function pageUrl(criteria: URLSearchParams, page: number) {
  return samplesUrl(pageCriteria(criteria, page))
}

type Column = (typeof tableColumns)[number]
type ColumnId = Column['label']
const columnPreferences = 'agriscan.samples.hidden-columns'

function readHiddenColumns(): ReadonlySet<string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(columnPreferences) ?? 'null')
    if (Array.isArray(saved)) return new Set(saved.filter((value) => typeof value === 'string'))
  } catch {
    // Unreadable preferences fall back to the defaults.
  }
  return new Set(defaultHiddenColumns)
}

function StatusTabs({ criteria, stats }: { criteria: URLSearchParams; stats: SampleKpiStats | null }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const st = statusCopy[locale]
  const selected = criteria.get('status')
  const items = [
    { value: '', label: t.allSamples, count: stats?.total ?? null },
    { value: 'completed', label: st.completed, count: stats?.counts.completed ?? null },
    { value: 'in_analysis', label: t.statInQueue, count: stats ? stats.counts.pending + stats.counts.in_progress : null },
    { value: 'flagged', label: st.flagged, count: stats?.counts.flagged ?? null },
  ]
  return (
    <nav aria-label={t.status} className="ws-tabs">
      {items.map(({ value, label, count }) => {
        const active = value === (selected ?? '')
        return (
          <Link key={value} to={sampleStatusUrl(criteria, value)} aria-current={active ? 'page' : undefined}>
            {label}
            {count !== null && <span className="samples-tab-count">{count}</span>}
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
    <Disclosure
      label={t.customize}
      className="samples-customize"
      triggerClassName="samples-customize-btn"
      icon={<><Settings aria-hidden="true" className="size-4" /><span>{t.customize}</span><span aria-hidden="true" className="ws-chevron" /></>}
    >
      <input type="search" aria-label={t.columnSearch} placeholder={t.columnSearch} className="ws-field mb-3" value={search}
        onChange={(event) => setSearch(event.currentTarget.value)} />
      <fieldset className="grid gap-1">
        <legend className="mb-1 text-xs text-muted">{t.columns}</legend>
        {matches.length === 0 && <p className="text-sm text-muted">{t.noColumns}</p>}
        {matches.map(({ label }) => (
          <label key={label} className="samples-column-toggle">
            <span>{t[label]}</span>
            <input type="checkbox" role="switch" className="ws-switch" aria-checked={label === 'id' || !hidden.has(label)} checked={label === 'id' || !hidden.has(label)} disabled={label === 'id'} onChange={() => toggle(label)} />
          </label>
        ))}
      </fieldset>
      <button type="button" className="mt-3 cursor-pointer text-xs font-semibold text-brand hover:underline" onClick={() => onChange(new Set(defaultHiddenColumns))}>{t.resetColumns}</button>
    </Disclosure>
  )
}

function ToxinsRatio({ row }: { row: SampleSummary }) {
  const { locale } = useLocale()
  if (row.tested_toxin_count === 0) return <span className="text-muted">—</span>
  if (row.positive_toxin_count > 0) {
    return <span className="samples-toxins"><span className="font-semibold text-danger">{row.positive_toxin_count}</span> / {row.tested_toxin_count} {sampleCopy[locale].toxinsDetectedShort}</span>
  }
  return <span className="samples-toxins text-muted">0 / {row.tested_toxin_count}</span>
}

function FoodFeedCell({ foodFeedType, subType }: { foodFeedType: SampleSummary['food_feed_type']; subType: string }) {
  const { locale } = useLocale()
  if (!foodFeedType) return <span className="samples-food-feed">{subType}</span>
  const FoodIcon = foodFeedType === 'feed' ? PawPrint : Utensils
  return (
    <span className="samples-food-feed">
      <span className="samples-food-pill" data-kind={foodFeedType}>
        <FoodIcon aria-hidden="true" className="size-3.5" />
        <span>{foodCopy[locale][foodFeedType]}</span>
      </span>
      <span>{subType}</span>
    </span>
  )
}

function SampleStatusPill({ status, label }: { status: SampleSummary['status']; label: string }) {
  const StatusIcon = statusIcons[status]
  return (
    <span className="samples-status-pill" data-tone={status}>
      <StatusIcon aria-hidden="true" className="size-3.5" />
      <span>{label}</span>
    </span>
  )
}

function SampleStatusCell({ status, processState }: { status: SampleSummary['status']; processState: string | null | undefined }) {
  const { locale } = useLocale()
  const pill = <SampleStatusPill status={status} label={statusCopy[locale][status]} />
  if (status === 'completed' || !processState) return pill
  return (
    <span className="samples-status-stack">
      {pill}
      <span className="samples-step">
        <span className="sr-only">{processCopy[locale].current}: </span>
        <span>{stateLabel(locale, processState)}</span>
      </span>
    </span>
  )
}

const cellClasses: Partial<Record<ColumnId, string>> = { tested: 'samples-num-col', positive: 'samples-num-col', status: 'samples-status-cell' }

function RiskPill({ tone, label }: { tone: keyof typeof riskLabels; label: string }) {
  const RiskIcon = riskIcons[tone]
  return (
    <span className="samples-risk-pill" data-tone={tone}>
      <RiskIcon aria-hidden="true" className="size-3.5" />
      <span>{label}</span>
    </span>
  )
}

function RowOverflowMenu({ sampleId, criteria, canEdit, canExport }: {
  sampleId: string; criteria: URLSearchParams; canEdit: boolean; canExport: boolean
}) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  return (
    <Disclosure
      label={`${t.moreActions} · ${sampleId}`}
      className="samples-row-menu"
      triggerClassName="samples-more-btn"
      icon={<MoreHorizontal aria-hidden="true" className="size-4" />}
    >
      <div className="samples-menu-list">
        {canEdit && (
          <Link to={sampleEditUrl(sampleId, criteria)} className="samples-menu-item">
            <Pencil aria-hidden="true" className="size-3.5" />
            <span>{t.editRow}</span>
          </Link>
        )}
        {canExport && (
          <Link to={sampleExportUrl(sampleId, criteria)} className="samples-menu-item">
            <Download aria-hidden="true" className="size-3.5" />
            <span>{t.exportThisSample}</span>
          </Link>
        )}
      </div>
    </Disclosure>
  )
}

function SampleRow({ row, criteria, updating, columns, regionHidden, canEdit, canExport, canSelect }: {
  row: SampleSummary; criteria: URLSearchParams; updating: boolean; columns: readonly Column[]; regionHidden: boolean
  canEdit: boolean; canExport: boolean; canSelect: boolean
}) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const detail = sampleDetailUrl(row.sample_id, criteria)
  const tone = riskTone(row)
  const values: Record<ColumnId, ReactNode> = {
    id: row.sample_id,
    region: row.region,
    province: regionHidden ? (
      <span className="samples-location">
        <span>{row.province}</span>
        <span className="samples-location-region">{row.region}</span>
      </span>
    ) : row.province,
    district: row.district.trim() === '' ? t.unspecified : row.district,
    foodFeed: <FoodFeedCell foodFeedType={row.food_feed_type} subType={row.sub_type} />,
    collected: row.collection_date === null ? t.unspecified : <time dateTime={row.collection_date}>{formatDate(row.collection_date)}</time>,
    received: <time dateTime={row.received_at}>{formatDate(row.received_at)}</time>,
    toxins: <ToxinsRatio row={row} />,
    risk: <RiskPill tone={tone} label={t[riskLabels[tone]]} />,
    status: <SampleStatusCell status={row.status} processState={row.process_state} />,
    tested: row.tested_toxin_count,
    positive: <span className={row.positive_toxin_count > 0 ? 'samples-positive-count' : undefined}>{row.positive_toxin_count}</span>,
    recordedBy: row.recorded_by_name || t.unspecified,
  }

  return (
    <tr data-risk={tone === 'positive' ? 'positive' : undefined}>
      {canSelect && <BulkDeleteRowCell id={row.sample_id} />}
      {columns.map(({ label }) => label === 'id'
        ? (
          <th key={label} scope="row">
            <div className="samples-id">{updating ? values.id : <Link to={detail} className="samples-record">{values.id}</Link>}</div>
          </th>
        )
        : <td key={label} className={cellClasses[label]}>{values[label]}</td>)}
      <td className="samples-actions-cell">
        {!updating && (
          <div className="samples-row-actions">
            <Link to={detail} className="ws-control samples-view-details" aria-label={`${t.viewDetails} · ${row.sample_id}`} title={t.viewDetails}>
              <Eye aria-hidden="true" className="size-3.5" />
              <span>{t.viewRow}</span>
            </Link>
            {(canEdit || canExport) && (
              <RowOverflowMenu sampleId={row.sample_id} criteria={criteria} canEdit={canEdit} canExport={canExport} />
            )}
          </div>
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
        aria-label={`${t[column]} · ${t.sort} · ${sortCopy[locale][nextSort]}`}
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
    <nav aria-label={t.page} className="ws-pagination">
      <output>{updating ? t.updating : `${offset + 1}–${offset + shown} ${t.rangeOf} ${total} ${t.count.toLocaleLowerCase(locale)}`}</output>
      <div className="flex flex-wrap items-center gap-2">
        {!updating && page > 1 && <Link className="ws-control" to={pageUrl(criteria, page - 1)}>{t.previous}</Link>}
        <span className="ws-current-page" aria-current="page">{t.page} {page} / {pages}</span>
        {!updating && page < pages && <Link className="ws-control" to={pageUrl(criteria, page + 1)}>{t.next}</Link>}
        <label className="flex items-center gap-2">
          <span className="sr-only">{t.perPage}</span>
          <select className="ws-control" value={pageSize} onChange={(event) => onSize(event.currentTarget.value)}>
            {samplePageSizes.map((size) => <option key={size} value={size}>{size} · {t.perPage}</option>)}
          </select>
        </label>
      </div>
    </nav>
  )
}

function SamplesTable({ rows, criteria, total, page, pages, pageSize, updating, columns, regionHidden, editScope, userId, canExport, canSelect, onSize }: {
  rows: SampleSummary[]; criteria: URLSearchParams; total: number; page: number; pages: number; pageSize: number
  updating: boolean; columns: readonly Column[]; regionHidden: boolean; editScope: SamplesOutletContext['editScope']; userId: number
  canExport: boolean; canSelect: boolean; onSize: (size: string) => void
}) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  return (
    <div className="ws-table-frame samples-results-frame">
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard users can scroll the table. */}
      <section className="ws-table-scroll" aria-label={t.title} aria-busy={updating} tabIndex={0}>
        <table className="ws-table samples-table">
          <caption className="sr-only">{t.title}</caption>
          <thead>
            <tr>
              {canSelect && <BulkDeleteHeadCell />}
              {columns.map(({ label, sortable }) => sortable
                ? <SortHeader key={label} column={label} criteria={criteria} />
                : <th key={label} scope="col" className={label === 'tested' || label === 'positive' ? 'samples-num-col' : undefined}>{t[label]}</th>)}
              <th scope="col" className="samples-actions-head">{t.actions}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => <SampleRow key={row.sample_id} row={row} criteria={criteria} updating={updating} columns={columns} regionHidden={regionHidden}
              canEdit={canEditSample(editScope, userId, row.recorded_by_id ?? null)} canExport={canExport} canSelect={canSelect} />)}
          </tbody>
        </table>
      </section>
      <SamplesPagination criteria={criteria} page={page} pages={pages} pageSize={pageSize} total={total}
        shown={rows.length} updating={updating} onSize={onSize} />
    </div>
  )
}

function HeadingActions({ criteria, canExport, canImport, canAdd }: {
  criteria: URLSearchParams | null; canExport: boolean; canImport: boolean; canAdd: boolean
}) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const query = criteria ? criteria.toString() : ''
  return (
    <>
      {canExport && criteria && (
        <Link to={{ pathname: '/samples/export', search: query }} className="ws-control">
          <Icon className="size-4"><path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4" /></Icon>
          {t.export}
        </Link>
      )}
      {canImport && (
        <Link to={{ pathname: '/samples/import', search: query }} className={canAdd ? 'ws-control' : 'ws-control ws-primary'}>
          <Icon className="size-4"><path d="M12 15V3m-4 4 4-4 4 4M5 14v6h14v-6" /></Icon>
          {t.importData}
        </Link>
      )}
      {canAdd && (
        <Link to="/samples/new" className="ws-control ws-primary">
          <Plus aria-hidden="true" className="size-4" />
          <span>{formCopy[locale].addSample}</span>
        </Link>
      )}
    </>
  )
}

function EmptyState({ filtered, criteria }: { filtered: boolean; criteria: URLSearchParams }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]

  return (
    <div className="ws-state mt-3">
      <span className="ws-state-icon">
        <Icon className="size-5"><path d="M9 3h6m-5 0v7l-5 8a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-8V3M8 15h8" /></Icon>
      </span>
      <output className="ws-state-title">{filtered ? t.noMatches : t.empty}</output>
      {filtered && (
        <Link to={samplesUrl(clearedSampleFilters(criteria))} className="ws-control">
          {t.resetFilters}
        </Link>
      )}
      {!filtered && <Link to="/guide#samples" className="ws-control">{t.emptyGuide}</Link>}
    </div>
  )
}

/** The Export and Import pop-ups have addresses of their own, under the page they open over. */
function useSamplePopup() {
  const exporting = useMatch('/samples/export') !== null
  const importing = useMatch('/samples/import') !== null
  const { pathname, search, state } = useLocation()
  const navigate = useNavigate()
  // Replaces the pop-up's entry, so Back does not open it again.
  // The list address keeps its filters but not the one record a row's export pop-up was about.
  const close = () => {
    const rest = new URLSearchParams(search)
    rest.delete('sample_id')
    void navigate({ pathname: '/samples', search: rest.toString() }, { replace: true })
  }
  const viewing = typeof state === 'object' && state !== null && 'viewImport' in state
  return { exporting, importing, viewing, pathname, search, close }
}

function ExportPopup({ search, criteria, onClose }: { search: URLSearchParams; criteria: URLSearchParams | null; onClose: () => void }) {
  const id = readSampleID(search)
  // An ID that cannot be read must not widen the export to everything.
  const unreadableID = search.has('sample_ids') || (search.has('sample_id') && id === null)
  return <SampleExportDialog criteria={unreadableID ? null : criteria} sampleId={id ?? undefined} onClose={onClose} />
}

export default function SamplesPage() {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const { token, signInAgain, scope, canExport, canCreate, canUpdate, canAddSample, canDelete, editScope, userId } = useOutletContext<SamplesOutletContext>()
  const [current, setCurrent] = useSearchParams()
  const [hiddenColumns, setHiddenColumns] = useState(readHiddenColumns)
  const columns = tableColumns.filter(({ label }) => label === 'id' || !hiddenColumns.has(label))
  const regionHidden = hiddenColumns.has('region')
  const popup = useSamplePopup()
  const [jobId, setJobId] = useState<number | null>(null)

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
  const filterOptions = useQuery({
    queryKey: ['sample-filter-options', scope],
    queryFn: ({ signal }) => listSampleFilterOptions(token, signal),
  })

  let optionsState: ComponentProps<typeof SampleFilters>['options'] = { status: 'pending' }
  // A failed reload keeps what was loaded. Access gone empties the query in the client.
  if (filterOptions.data) {
    optionsState = { status: 'ready', locations: filterOptions.data.locations, subTypes: filterOptions.data.sub_types }
  } else if (filterOptions.isError) {
    optionsState = { status: 'error', retry: () => { void filterOptions.refetch() } }
  }
  // A failed reload keeps what was loaded. Access gone empties the query in the client.
  const loaded = result.data
  // The counts cover every status, unlike `total`, which follows the status filter for the table.
  const counts = criteria && loaded && !result.isPlaceholderData ? loaded.status_counts : null
  const stats = counts && { total: counts.pending + counts.in_progress + counts.completed + counts.flagged, counts }
  const count = criteria && loaded ? { shown: loaded.data.length, total: loaded.total } : null
  const filtered = criteria !== null && sampleFilterFields.some((field) => criteria.has(field))

  let body: ReactNode
  if (!criteria) {
    body = (
      <p role="alert" className="ws-alert ws-alert-title mt-3">
        <Icon className="size-5 shrink-0"><circle cx="12" cy="12" r="9" /><path d="M12 8v4m0 4h.01" /></Icon>
        {t.invalidFilters}
      </p>
    )
  } else if (result.isPending || (result.isPlaceholderData && result.data.total === 0)) {
    body = (
      <div className="ws-state ws-state-inline mt-3">
        <Icon className="ws-spinner size-5 text-brand"><path d="M21 12a9 9 0 1 1-6.2-8.56" /></Icon>
        <output className="text-sm font-semibold text-muted">{t.loading}</output>
      </div>
    )
  } else {
    const failure = result.error && (
      <div className="mt-3"><SampleError error={result.error} onRetry={() => { void result.refetch() }} onSignIn={signInAgain} /></div>
    )
    let list: ReactNode = null
    if (loaded) {
      const { data, total, page, page_size } = loaded
      const pages = Math.max(1, Math.ceil(total / page_size))
      if (total === 0) {
        list = <EmptyState filtered={filtered} criteria={criteria} />
      } else if (page > pages && !result.isPlaceholderData) {
        // In the body, not instead of the page: an open pop-up has to stay mounted.
        list = <Navigate to={{ pathname: popup.pathname, search: pageCriteria(current, pages).toString() }} replace />
      } else {
        list = <SamplesTable rows={data} criteria={criteria} total={total} page={page} pages={pages} pageSize={page_size}
          updating={result.isPlaceholderData} columns={columns} regionHidden={regionHidden} editScope={editScope} userId={userId}
          canExport={canExport} canSelect={canDelete} onSize={changePageSize} />
      }
    }
    body = <>{failure}{list}</>
  }

  const tools = (
    <div className="samples-results-tools">
      {count && <p className="samples-count">{`${t.showing} ${count.shown} ${t.rangeOf} ${count.total} ${t.samplesUnit}`}</p>}
      <CustomizeColumns hidden={hiddenColumns} onChange={customizeColumns} />
    </div>
  )

  return (
    <BulkDeleteProvider token={token} updating={result.isPlaceholderData} rowIds={loaded?.data.map((row) => row.sample_id) ?? []} onSignIn={signInAgain}>
    <section className="ws-page">
      <PageHeading
        title={t.title}
        meta={<span className="samples-scope">{scope === 'lab_all_samples' ? t.scopeAll : t.scopeOwn}</span>}
        description={t.subtitle}
        actions={
          <HeadingActions
            criteria={criteria}
            canExport={canExport}
            canImport={canCreate || canUpdate}
            canAdd={canAddSample}
          />
        }
      />
      <SampleNotice />
      <BulkDeleteNotice />
      <SampleKpis stats={stats} criteria={criteria ?? emptyCriteria} />
      <SampleFilters
        criteria={criteria ?? emptyCriteria}
        onChange={(next, replace) => setCurrent(next, { replace })}
        options={optionsState}
      />
      <div className="samples-results-bar">
        <StatusTabs criteria={criteria ?? emptyCriteria} stats={stats} />
        {canDelete ? <BulkDeleteTools>{tools}</BulkDeleteTools> : tools}
      </div>
      {jobId !== null && (
        <ImportStatus key={jobId} id={jobId} token={token} signInAgain={signInAgain} search={popup.search} onDismiss={() => setJobId(null)} />
      )}
      {body}
      {popup.exporting && <ExportPopup search={current} criteria={criteria} onClose={popup.close} />}
      {popup.importing && (
        <Suspense fallback={null}>
          <ImportDialog jobId={popup.viewing ? jobId : null} onJob={setJobId} onClose={popup.close} />
        </Suspense>
      )}
    </section>
    </BulkDeleteProvider>
  )
}
