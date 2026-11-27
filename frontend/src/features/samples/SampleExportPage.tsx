import { useState } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router'
import { useLocale } from '../../shared/i18n/locale'
import { useAuth } from '../auth/auth'
import { sampleCopy, sampleFilterChips } from './copy'
import { parseSampleCriteria, readSampleID, sampleDetailUrl, samplesUrl } from './sampleCriteria'
import { SampleExportButton } from './SampleExportButton'
import { VIEW_SAMPLES_ACTION, type SamplesOutletContext } from './SamplesBoundary'
import type { SampleExportFormat } from './samplesApi'

const unfiltered = new URLSearchParams()
const formats = ['csv', 'xlsx'] as const satisfies readonly SampleExportFormat[]

export default function SampleExportPage() {
  const { locale } = useLocale()
  const { can } = useAuth()
  const { token, signInAgain, scope } = useOutletContext<SamplesOutletContext>()
  const [search] = useSearchParams()
  const t = sampleCopy[locale]
  const criteria = parseSampleCriteria(search)
  const id = readSampleID(search)
  const invalidID = search.has('sample_ids') || (search.has('sample_id') && id === null)
  const chips = sampleFilterChips(criteria ?? unfiltered, locale)
  const hasFilters = chips.length > 0
  const hasCurrentSelection = hasFilters || criteria?.has('sort') === true
  const [bulk, setBulk] = useState(false)
  const [format, setFormat] = useState<SampleExportFormat>('csv')
  const useCurrentSelection = hasCurrentSelection && !bulk
  const returnCriteria = criteria ?? unfiltered
  let exportCriteria = useCurrentSelection ? returnCriteria : unfiltered
  if (id) exportCriteria = new URLSearchParams({ sample_id: id })
  const back = can(VIEW_SAMPLES_ACTION) && (
    <Link to={id ? sampleDetailUrl(id, returnCriteria) : samplesUrl(returnCriteria)} className="samples-control self-start">
      {id ? t.detail : t.back}
    </Link>
  )

  let error = ''
  if (invalidID) error = t.invalidId
  else if (!criteria) error = t.exportInvalidFilters

  return (
    <section className="samples-workspace">
      <header className="samples-page-heading">
        <div>
          <h1>{t.exportTitle}</h1>
          <p>{scope === 'lab_all_samples' ? t.scopeAll : t.scopeOwn}</p>
        </div>
        {back}
      </header>
      {error ? <p role="alert" className="text-danger">{error}</p> : (
        <div className="max-w-2xl space-y-6 rounded-lg border border-brand/15 bg-surface p-5 sm:p-6">
          {id ? <p className="wrap-anywhere"><strong>{t.id}</strong> · {id}</p> : (
            <ExportRecords chips={chips} current={useCurrentSelection} available={hasCurrentSelection} onBulkChange={setBulk} />
          )}
          <fieldset className="space-y-2">
            <legend className="mb-2 text-base font-semibold">{t.exportFormat}</legend>
            {formats.map((option) => (
              <label key={option} className="flex items-center gap-2">
                <input type="radio" name="format" checked={format === option} onChange={() => setFormat(option)} className="accent-brand" />
                {option === 'csv' ? 'CSV' : 'Excel (XLSX)'}
              </label>
            ))}
          </fieldset>
          <SampleExportButton key={id} criteria={exportCriteria} token={token} signInAgain={signInAgain} format={format}
            label={format === 'csv' ? t.exportCsv : t.exportXlsx} />
        </div>
      )}
    </section>
  )
}

function ExportRecords({ chips, current, available, onBulkChange }: {
  chips: ReturnType<typeof sampleFilterChips>
  current: boolean
  available: boolean
  onBulkChange: (value: boolean) => void
}) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  const sortedOnly = available && chips.length === 0

  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 text-base font-semibold">{t.exportScope}</legend>
      <label className="flex items-center gap-2">
        <input type="radio" name="records" checked={!current} onChange={() => onBulkChange(true)} className="accent-brand" />
        {t.exportAll}
      </label>
      <label className="flex items-center gap-2">
        <input type="radio" name="records" checked={current} disabled={!available} onChange={() => onBulkChange(false)} className="accent-brand" />
        {sortedOnly ? t.exportCurrentSort : t.exportFiltered}
      </label>
      {current && chips.length > 0 && (
        <ul aria-label={t.activeFilters} className="flex flex-wrap gap-2 pt-2">
          {chips.map(({ field, label, value }) => (
            <li key={field} className="rounded border border-brand/15 px-2 py-1 wrap-anywhere">{label} · {value}</li>
          ))}
        </ul>
      )}
    </fieldset>
  )
}
