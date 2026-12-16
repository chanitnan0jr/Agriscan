import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useOutletContext, useSearchParams } from 'react-router'
import { useLocale } from '../../shared/i18n/locale'
import { PageHeading } from '../../shared/ui/PageHeading'
import { useAuth } from '../auth/auth'
import { sampleCopy, sampleFilterChips } from './copy'
import { parseSampleCriteria, readSampleID, sampleDetailUrl, samplesUrl } from './sampleCriteria'
import { SampleExportButton } from './SampleExportButton'
import { VIEW_SAMPLES_ACTION, type SamplesOutletContext } from './SamplesBoundary'
import { listSamples, type SampleFileFormat } from './samplesApi'
import './Samples.css'

const unfiltered = new URLSearchParams()
const formats = ['csv', 'xlsx'] as const satisfies readonly SampleFileFormat[]
const pagingParams = ['page', 'page_size', 'sort'] as const

/** Radio rendered as a selectable card; the native input stays focusable and announced. */
function OptionCard({ name, checked, disabled = false, title, note, onSelect }: {
  name: string
  checked: boolean
  disabled?: boolean
  title: string
  note: string
  onSelect: () => void
}) {
  return (
    <label className="samples-export-option">
      <input type="radio" name={name} checked={checked} disabled={disabled} onChange={onSelect} />
      <span className="samples-export-option-title">{title}</span>
      <span className="samples-export-option-note">{note}</span>
    </label>
  )
}

function FilterChips({ chips }: { chips: ReturnType<typeof sampleFilterChips> }) {
  const { locale } = useLocale()
  if (chips.length === 0) return null
  return (
    <ul aria-label={sampleCopy[locale].activeFilters} className="samples-export-chips">
      {chips.map(({ field, label, value }) => <li key={field}>{label} · {value}</li>)}
    </ul>
  )
}

function SummaryRow({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="samples-export-row">
      <dt>{term}</dt>
      <dd>{children}</dd>
    </div>
  )
}

function useExportCount(criteria: URLSearchParams, enabled: boolean, scope: string, token: string) {
  const counted = new URLSearchParams(criteria)
  for (const key of pagingParams) counted.delete(key)
  const query = counted.toString()
  const result = useQuery({
    queryKey: ['sample-export-count', scope, query],
    queryFn: ({ signal }) => listSamples(query, token, signal),
    enabled,
  })
  return result.isSuccess ? result.data.total : null
}

export default function SampleExportPage() {
  const { locale } = useLocale()
  const { can } = useAuth()
  const { token, signInAgain, scope, canView } = useOutletContext<SamplesOutletContext>()
  const [search] = useSearchParams()
  const t = sampleCopy[locale]
  const criteria = parseSampleCriteria(search)
  const id = readSampleID(search)
  const invalidID = search.has('sample_ids') || (search.has('sample_id') && id === null)
  const chips = sampleFilterChips(criteria ?? unfiltered, locale)
  const hasCurrentSelection = chips.length > 0 || criteria?.has('sort') === true
  const [bulk, setBulk] = useState(false)
  const [format, setFormat] = useState<SampleFileFormat>('csv')
  const useCurrentSelection = hasCurrentSelection && !bulk
  const returnCriteria = criteria ?? unfiltered
  let exportCriteria = useCurrentSelection ? returnCriteria : unfiltered
  if (id) exportCriteria = new URLSearchParams({ sample_id: id })
  const back = can(VIEW_SAMPLES_ACTION) && (
    <Link to={id ? sampleDetailUrl(id, returnCriteria) : samplesUrl(returnCriteria)} className="ws-control">
      {id ? t.detail : t.back}
    </Link>
  )
  const invalid = invalidID || !criteria
  const total = useExportCount(exportCriteria, canView && !invalid && !id, scope, token)
  const empty = total === 0
  const scopeLabel = scope === 'lab_all_samples' ? t.scopeAll : t.scopeOwn
  const allNote = scope === 'lab_all_samples' ? t.exportAllLab : t.exportAllOwn
  const formatName = format === 'csv' ? t.exportCsvName : t.exportXlsxName
  const error = invalidID ? t.invalidId : t.exportInvalidFilters
  const currentLabel = hasCurrentSelection && chips.length === 0 ? t.exportCurrentSort : t.exportFiltered
  const recordsLabel = useCurrentSelection ? currentLabel : t.exportAll

  return (
    <section className="ws-page">
      <PageHeading title={t.exportTitle} meta={<span className="samples-scope">{scopeLabel}</span>} description={t.exportIntro} actions={back} />
      {invalid ? <p role="alert" className="text-danger">{error}</p> : (
        <div className="samples-export-layout">
          <div className="ws-surface">
            {id ? (
              <section className="ws-surface-body" aria-labelledby="export-records">
                <h2 id="export-records" className="ws-section-title">{t.exportThisSample}</h2>
                <p className="samples-export-id"><span className="ws-section-note">{t.id}</span> {id}</p>
              </section>
            ) : (
              <fieldset className="ws-surface-body samples-export-group">
                <legend className="ws-section-title">{t.exportScope}</legend>
                <div className="samples-export-options">
                  <OptionCard name="records" checked={!useCurrentSelection} title={t.exportAll} note={allNote} onSelect={() => setBulk(true)} />
                  <OptionCard name="records" checked={useCurrentSelection} disabled={!hasCurrentSelection}
                    title={currentLabel}
                    note={hasCurrentSelection ? t.exportFilteredNote : t.exportNoFilters} onSelect={() => setBulk(false)} />
                </div>
              </fieldset>
            )}
            <fieldset className="ws-surface-body samples-export-group">
              <legend className="ws-section-title">{t.exportFormat}</legend>
              <div className="samples-export-options">
                {formats.map((option) => (
                  <OptionCard key={option} name="format" checked={format === option} onSelect={() => setFormat(option)}
                    title={option === 'csv' ? t.exportCsvName : t.exportXlsxName} note={option === 'csv' ? t.exportCsvNote : t.exportXlsxNote} />
                ))}
              </div>
            </fieldset>
          </div>
          <aside className="ws-surface samples-export-summary" aria-labelledby="export-summary">
            <div className="ws-surface-body ws-stack">
              <h2 id="export-summary" className="ws-section-title">{t.exportSummary}</h2>
              <dl>
                <SummaryRow term={t.exportSelection}>{id ?? recordsLabel}</SummaryRow>
                <SummaryRow term={t.exportFormat}>{formatName}</SummaryRow>
                {!id && canView && (
                  <SummaryRow term={t.exportRecordCount}>
                    {total === null ? <span className="text-muted">{t.exportCountUnknown}</span> : <span className="tabular-nums">{total} {t.exportRecords}</span>}
                  </SummaryRow>
                )}
              </dl>
              {!id && useCurrentSelection && <FilterChips chips={chips} />}
              {empty && <output className="ws-section-note">{t.exportEmpty}</output>}
              <SampleExportButton key={id} criteria={exportCriteria} token={token} signInAgain={signInAgain} formats={[format]} primary disabled={empty} />
            </div>
          </aside>
        </div>
      )}
    </section>
  )
}
