import { useLocale } from '../../shared/i18n/locale'
import { formatCount, formatPercent, publicCopy } from './publicCopy'
import { PublicTableScroll } from './PublicTableScroll'
import { PublicValue } from './PublicValue'

export type PublicRateRow = {
  readonly key: string
  readonly name: string
  readonly detail?: string | null
  readonly total: number
  readonly positive: number | null
  readonly pct: number | null
}

type Labels = { name: string; detail?: string; total: string }

function RateBar({ pct }: { pct: number | null }) {
  if (pct === null) return null
  return <span className="public-bar" aria-hidden="true"><i style={{ inlineSize: `${String(pct)}%` }} /></span>
}

/** Name / (detail) / total / positive / share table used for regions, provinces, commodities and toxins. */
export function PublicRateTable({ caption, labels, rows }: { caption: string; labels: Labels; rows: readonly PublicRateRow[] }) {
  const { locale } = useLocale()
  const t = publicCopy[locale]
  const hasDetail = labels.detail !== undefined
  return (
    <PublicTableScroll label={caption}>
        <thead>
          <tr>
            <th scope="col">{labels.name}</th>
            {hasDetail && <th scope="col">{labels.detail}</th>}
            <th scope="col">{labels.total}</th>
            <th scope="col">{t.positive}</th>
            <th scope="col">{t.rate}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <th scope="row">{row.name}</th>
              {hasDetail && <td><PublicValue value={row.detail ?? null} /></td>}
              <td><PublicValue value={formatCount(locale, row.total)} /></td>
              <td><PublicValue value={formatCount(locale, row.positive)} /></td>
              <td><span className="public-rate"><PublicValue value={formatPercent(locale, row.pct)} /><RateBar pct={row.pct} /></span></td>
            </tr>
          ))}
        </tbody>
      </PublicTableScroll>
  )
}
