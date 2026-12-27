import { lazy, Suspense, useId } from 'react'
import { useLocale } from '../../shared/i18n/locale'
import { chartVar } from './chartColors'
import { dashboardCopy } from './copy'
import type { MapProvince } from './ProvinceMap'
import { publicCopy } from './publicCopy'
import { riskLevels } from './riskSummary'

const ProvinceMap = lazy(() => import('./ProvinceMap'))

export default function PublicProvinceMap({ rows }: { rows: readonly MapProvince[] }) {
  const { locale } = useLocale()
  const t = publicCopy[locale]
  const title = useId()
  const description = useId()
  const hasData = rows.length > 0
  return (
    <section className="ws-surface-body public-province-map" aria-labelledby={title} aria-describedby={hasData ? description : undefined}>
      <div>
        <h3 id={title} className="ws-section-title">{t.mapTitle}</h3>
        {hasData && <p className="ws-section-note">{dashboardCopy[locale].atlasRate}</p>}
      </div>
      {hasData ? <MapContent rows={rows} description={description} /> : <p className="ws-section-note">{t.noData}</p>}
    </section>
  )
}

function MapContent({ rows, description }: { rows: readonly MapProvince[]; description: string }) {
  const { locale } = useLocale()
  const t = publicCopy[locale]
  return <>
    <p id={description} className="sr-only">{t.mapTable}</p>
    <div className="public-map-frame">
      <Suspense fallback={null}>
        <ProvinceMap rows={rows} noDataLabel={t.noValue} scrollOnTouch />
      </Suspense>
    </div>
    <MapLegend />
  </>
}

function MapLegend() {
  const { locale } = useLocale()
  const t = publicCopy[locale]
  const labels = dashboardCopy[locale]
  return <ul className="public-map-legend" aria-label={labels.riskSeverity}>
    {riskLevels.map((level) => <li key={level}>
      <i aria-hidden="true" style={{ background: chartVar('risk-' + level) }} />
      {labels[`levelName_${level}`]}{level === 'none' && ' (0%)'}
    </li>)}
    <li><i aria-hidden="true" data-mark="small" />{t.mapSmallGroup}</li>
    <li><i aria-hidden="true" data-mark="nodata" />{t.noValue}</li>
  </ul>
}
