import { useState } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router'
import { useLocale } from '../../shared/i18n/locale'
import { useAuth } from '../auth/auth'
import { sampleCopy, sampleFilterChips } from './copy'
import { parseSampleCriteria, samplesUrl } from './sampleCriteria'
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
  const chips = sampleFilterChips(criteria ?? unfiltered, locale)
  const hasFilters = chips.length > 0
  const [bulk, setBulk] = useState(false)
  const [format, setFormat] = useState<SampleExportFormat>('csv')
  const filtered = hasFilters && !bulk
  const back = can(VIEW_SAMPLES_ACTION) && (
    <Link to={samplesUrl(criteria ?? unfiltered)} className="samples-control self-start">{t.back}</Link>
  )

  return (
    <section className="samples-workspace">
      <header className="samples-page-heading">
        <div>
          <h1>{t.exportTitle}</h1>
          <p>{scope === 'lab_all_samples' ? t.scopeAll : t.scopeOwn}</p>
        </div>
        {back}
      </header>
      {criteria ? (
        <div className="max-w-2xl space-y-6 rounded-lg border border-brand/15 bg-surface p-5 sm:p-6">
          <fieldset className="space-y-2">
            <legend className="mb-2 text-base font-semibold">{t.exportScope}</legend>
            <label className="flex items-center gap-2">
              <input type="radio" name="records" checked={!filtered} onChange={() => setBulk(true)} className="accent-brand" />
              {t.exportAll}
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="records" checked={filtered} disabled={!hasFilters} onChange={() => setBulk(false)} className="accent-brand" />
              {t.exportFiltered}
            </label>
            {filtered && (
              <ul aria-label={t.activeFilters} className="flex flex-wrap gap-2 pt-2">
                {chips.map(({ field, label, value }) => (
                  <li key={field} className="rounded border border-brand/15 px-2 py-1 wrap-anywhere">{label} · {value}</li>
                ))}
              </ul>
            )}
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="mb-2 text-base font-semibold">{t.exportFormat}</legend>
            {formats.map((option) => (
              <label key={option} className="flex items-center gap-2">
                <input type="radio" name="format" checked={format === option} onChange={() => setFormat(option)} className="accent-brand" />
                {option === 'csv' ? 'CSV' : 'Excel (XLSX)'}
              </label>
            ))}
          </fieldset>
          <SampleExportButton criteria={filtered ? criteria : unfiltered} token={token} signInAgain={signInAgain} format={format}
            label={format === 'csv' ? t.exportCsv : t.exportXlsx} />
        </div>
      ) : <p role="alert" className="text-danger">{t.exportInvalidFilters}</p>}
    </section>
  )
}
