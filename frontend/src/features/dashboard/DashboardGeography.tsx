import { lazy, Suspense, useState } from 'react'
import { useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import type { DashboardScope, DashboardSections } from './dashboardApi'
import RegionalRiskRanking from './RegionalRiskRanking'

const RegionalRiskMap = lazy(() => import('./RegionalRiskMap'))

export function DashboardGeography({ regional, province, query, token, scope }: {
  regional: DashboardSections['regional']
  province: readonly string[]
  query: string
  token: string
  scope: DashboardScope
}) {
  const [byCount, setByCount] = useState(false)
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  return (
    <div className="dash-geo">
      <Suspense fallback={<section aria-label={t.atlas} className="db-card min-h-[30rem]" />}>
        <RegionalRiskMap rows={regional.provinces} province={province} query={query} scope={scope} token={token}
          byCount={byCount} onModeChange={setByCount} />
      </Suspense>
      <RegionalRiskRanking regional={regional} province={province} query={query} byCount={byCount} />
    </div>
  )
}
