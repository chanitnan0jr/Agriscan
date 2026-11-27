import { lazy, Suspense, useState } from 'react'
import { useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import type { DashboardScope, DashboardSections } from './dashboardApi'
import RegionalRiskRanking from './RegionalRiskRanking'

const RegionalRiskMap = lazy(() => import('./RegionalRiskMap'))

export function DashboardGeography({ regional, province, query, token, scope }: {
  regional: DashboardSections['regional']
  province: string
  query: string
  token: string
  scope: DashboardScope
}) {
  const [byCount, setByCount] = useState(false)
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  return (
    <div className="mt-12 grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,65fr)_minmax(0,35fr)]">
      <Suspense fallback={<section aria-label={t.atlas} className="dash-panel min-h-[420px]" />}>
        <RegionalRiskMap rows={regional.provinces} province={province} query={query} scope={scope} token={token}
          byCount={byCount} onModeChange={setByCount} />
      </Suspense>
      <RegionalRiskRanking regional={regional} province={province} query={query} byCount={byCount} />
    </div>
  )
}
