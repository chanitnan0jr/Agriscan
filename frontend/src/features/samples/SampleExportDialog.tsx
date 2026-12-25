import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useOutletContext } from 'react-router'
import { appCopy, useLocale } from '../../shared/i18n/locale'
import { ModalDialog } from '../../shared/ui/ModalDialog'
import { sampleCopy, sampleFilterChips } from './copy'
import { SampleExportButton } from './SampleExportButton'
import type { SamplesOutletContext } from './SamplesBoundary'
import { listSamples, type SampleFileFormat } from './samplesApi'
import './Samples.css'

const unfiltered = new URLSearchParams()
const formats = ['csv', 'xlsx'] as const satisfies readonly SampleFileFormat[]
const pagingParams = ['page', 'page_size', 'sort'] as const
const downloadIcon = 'M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4'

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
    <label className="ws-option">
      <input type="radio" name={name} checked={checked} disabled={disabled} onChange={onSelect} />
      <span className="ws-option-title">{title}</span>
      <span className="ws-option-note">{note}</span>
    </label>
  )
}

function OptionGroup({ legend, children }: { legend: string; children: ReactNode }) {
  return (
    <fieldset className="samples-export-group">
      <legend className="ws-section-title">{legend}</legend>
      <div className="ws-options">{children}</div>
    </fieldset>
  )
}

function FilterChips({ chips }: { chips: ReturnType<typeof sampleFilterChips> }) {
  const { locale } = useLocale()
  if (chips.length === 0) return null
  return (
    <ul aria-label={sampleCopy[locale].activeFilters} className="samples-export-chips">
      {chips.map(({ field, raw, label, value }) => <li key={`${field}:${raw}`}>{label} · {value}</li>)}
    </ul>
  )
}

/** The format choice and the download of `criteria`; `children` say how much that is. */
function ExportDownload({ criteria, disabled = false, children }: { criteria: URLSearchParams; disabled?: boolean; children?: ReactNode }) {
  const { locale } = useLocale()
  const { token, signInAgain } = useOutletContext<SamplesOutletContext>()
  const [format, setFormat] = useState<SampleFileFormat>('csv')
  const t = sampleCopy[locale]
  return (
    <>
      <OptionGroup legend={t.exportFormat}>
        {formats.map((option) => (
          <OptionCard key={option} name="format" checked={format === option} onSelect={() => setFormat(option)}
            title={option === 'csv' ? t.exportCsvName : t.exportXlsxName} note={option === 'csv' ? t.exportCsvNote : t.exportXlsxNote} />
        ))}
      </OptionGroup>
      {children}
      <SampleExportButton criteria={criteria} token={token} signInAgain={signInAgain} format={format} disabled={disabled} />
    </>
  )
}

function useExportCount(criteria: URLSearchParams) {
  const { scope, token } = useOutletContext<SamplesOutletContext>()
  const counted = new URLSearchParams(criteria)
  for (const key of pagingParams) counted.delete(key)
  const query = counted.toString()
  const result = useQuery({
    queryKey: ['sample-export-count', scope, query],
    queryFn: ({ signal }) => listSamples(query, token, signal),
  })
  return result.isSuccess ? result.data.total : null
}

function RecordCount({ total }: { total: number | null }) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  return (
    <>
      <p className="samples-export-count">
        <span className="ws-section-note">{t.exportRecordCount}</span>
        {total === null
          ? <span className="text-muted">{t.exportCountUnknown}</span>
          : <strong className="tabular-nums">{total} {t.exportRecords}</strong>}
      </p>
      {total === 0 && <output className="ws-section-note">{t.exportEmpty}</output>}
    </>
  )
}

function RecordsExport({ criteria }: { criteria: URLSearchParams }) {
  const { locale } = useLocale()
  const { scope } = useOutletContext<SamplesOutletContext>()
  const t = sampleCopy[locale]
  const chips = sampleFilterChips(criteria, locale)
  const hasCurrentSelection = chips.length > 0 || criteria.has('sort')
  const [bulk, setBulk] = useState(false)
  const useCurrentSelection = hasCurrentSelection && !bulk
  const exportCriteria = useCurrentSelection ? criteria : unfiltered
  const total = useExportCount(exportCriteria)
  const currentLabel = hasCurrentSelection && chips.length === 0 ? t.exportCurrentSort : t.exportFiltered

  return (
    <>
      <OptionGroup legend={t.exportScope}>
        <OptionCard name="records" checked={!useCurrentSelection} title={t.exportAll}
          note={scope === 'lab_all_samples' ? t.exportAllLab : t.exportAllOwn} onSelect={() => setBulk(true)} />
        <OptionCard name="records" checked={useCurrentSelection} disabled={!hasCurrentSelection} title={currentLabel}
          note={hasCurrentSelection ? t.exportFilteredNote : t.exportNoFilters} onSelect={() => setBulk(false)} />
      </OptionGroup>
      {useCurrentSelection && <FilterChips chips={chips} />}
      <ExportDownload criteria={exportCriteria} disabled={total === 0}>
        <RecordCount total={total} />
      </ExportDownload>
    </>
  )
}

function ExportContent({ criteria, sampleId }: { criteria: URLSearchParams | null; sampleId: string | undefined }) {
  const { locale } = useLocale()
  const { canExport } = useOutletContext<SamplesOutletContext>()
  const t = sampleCopy[locale]
  if (!canExport) return <p role="alert" className="text-danger">{appCopy[locale].exportDenied}</p>
  if (!criteria) return <p role="alert" className="text-danger">{t.exportInvalidFilters}</p>
  return (
    <div className="samples-export">
      <p className="ws-section-note">{t.exportIntro}</p>
      {sampleId ? (
        <>
          <p className="samples-export-id"><span className="ws-section-note">{t.id}</span> {sampleId}</p>
          <ExportDownload criteria={new URLSearchParams({ sample_id: sampleId })} />
        </>
      ) : <RecordsExport criteria={criteria} />}
    </div>
  )
}

/** Export as a pop-up over the page that opened it; `criteria` is null when that page's address holds unusable filters. */
export function SampleExportDialog({ criteria, sampleId, onClose }: {
  criteria: URLSearchParams | null
  sampleId?: string | undefined
  onClose: () => void
}) {
  const { locale } = useLocale()
  const t = sampleCopy[locale]
  return (
    <ModalDialog title={sampleId ? t.exportThisSample : t.exportTitle} icon={downloadIcon} closeLabel={t.close} onClose={onClose}>
      <ExportContent criteria={criteria} sampleId={sampleId} />
    </ModalDialog>
  )
}
