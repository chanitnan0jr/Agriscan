import { Link } from 'react-router'
import type { CSSProperties } from 'react'
import { useLocale } from '../../shared/i18n/locale'
import shapes from './assets/thailand-provinces.json'
import { dashboardCopy } from './copy'
import type { DashboardSections } from './dashboardApi'
import { dashboardProvinceQuery } from './dashboardCriteria'

type GeographyProps = {
  regional: DashboardSections['regional']
  province: string
  query: string
}

const provinceAliases = new Map(Object.entries({
  bangkokmetropolis: 'bangkok',
  กรุงเทพมหานคร: 'bangkok',
  'กรุงเทพฯ': 'bangkok',
  phranakhonsiayutthaya: 'ayutthaya',
  พระนครศรีอยุธยา: 'ayutthaya',
  เชียงใหม่: 'chiangmai',
}))

function provinceKey(name: string) {
  const normalized = name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '')
  return provinceAliases.get(normalized) ?? normalized
}

const provinceShapes = shapes.map(({ name, path }) => ({ name, path, key: provinceKey(name) }))

export function DashboardGeography({ regional, province, query }: GeographyProps) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const ranked = regional.provinces.toSorted((a, b) =>
    b.positive_count - a.positive_count || a.province.localeCompare(b.province, locale))
  const byProvince = new Map<string, (typeof ranked)[number]>()
  for (const item of ranked) {
    const key = provinceKey(item.province)
    if (!byProvince.has(key)) byProvince.set(key, item)
  }
  const number = new Intl.NumberFormat(locale)
  const rate = (value: number) => number.format(value) + '%'

  return (
    <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section className="dash-panel" aria-labelledby="dashboard-map-title">
        <h2 id="dashboard-map-title" className="text-lg font-semibold">{t.map}</h2>
        <p className="mt-1 text-sm text-muted">{t.mapDescription}</p>
        <svg viewBox="0 0 286 500" className="dash-map mt-4" aria-label={t.map}>
          {provinceShapes.map(({ name, path, key }) => {
            const result = byProvince.get(key)
            if (!result) return <path key={name} d={path} aria-hidden="true" />
            const style: CSSProperties & { '--dash-rate': string } = { '--dash-rate': result.positive_pct + '%' }
            return (
              <Link key={name} to={dashboardProvinceQuery(query, result.province)} style={style}
                aria-current={province === result.province ? 'true' : undefined}
                aria-label={result.province + ' · ' + rate(result.positive_pct)}>
                <path d={path}><title>{result.province} · {rate(result.positive_pct)}</title></path>
              </Link>
            )
          })}
        </svg>
        <p className="mt-2 text-right text-xs text-muted">
          <a href="https://github.com/apisit/thailand.json" className="hover:underline">Thailand GeoJSON · Apisit Toompakdee</a>
        </p>
      </section>
      <section className="dash-panel" aria-labelledby="dashboard-ranking-title">
        <h2 id="dashboard-ranking-title" className="text-lg font-semibold">{t.ranking}</h2>
        <p className="mt-1 text-sm text-muted">{t.detected} · {t.rate}</p>
        {ranked.length === 0 && <p className="mt-3 text-muted">{t.unavailableSection}</p>}
        <ol className="mt-3 max-h-80 divide-y divide-brand/10 overflow-y-auto">
          {ranked.map((row) => <li key={row.province}>
            <Link to={dashboardProvinceQuery(query, row.province)}
              aria-current={province === row.province ? 'true' : undefined}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-md p-3 hover:bg-brand/6 aria-[current=true]:bg-brand/10">
              <span className="grid min-w-0 gap-0.5">
                <strong className="font-semibold">{row.province}</strong>
                <span className="text-xs text-muted">{row.region} · {number.format(row.sample_count)} {t.samples}</span>
              </span>
              <span className="text-sm font-semibold text-brand tabular-nums">
                {number.format(row.positive_count)} · {rate(row.positive_pct)}
              </span>
            </Link>
          </li>)}
        </ol>
        <details className="mt-4 border-t border-brand/10 pt-3">
          <summary className="cursor-pointer font-semibold">{t.regionTotals}</summary>
          <dl className="mt-2 grid gap-2">
            {regional.regions.map((region) => <div key={region.region} className="flex justify-between gap-3 text-sm">
              <dt>{region.region}</dt><dd>{number.format(region.sample_count)} · {rate(region.positive_pct)}</dd>
            </div>)}
          </dl>
        </details>
      </section>
    </div>
  )
}
