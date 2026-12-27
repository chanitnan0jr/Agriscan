import { useId, useMemo, useState } from 'react'
import { fillTemplate, useLocale } from '../../shared/i18n/locale'
import { chartVar } from './chartColors'
import { formatCount, formatPercent, publicCopy } from './publicCopy'
import { PublicValue } from './PublicValue'
import { isSmallGroup, riskLevel, smallGroupLast } from './riskSummary'

export type PublicRateRow = {
  readonly key: string
  readonly name: string
  readonly detail?: string | null
  readonly total: number
  readonly positive: number
  readonly pct: number
}

type Labels = { name: string; detail?: string; total: string }
const visibleRows = 10

function RateRow({ row, detailLabel }: { row: PublicRateRow; detailLabel?: string | undefined }) {
  const { locale } = useLocale()
  return (
    <tr>
      <th scope="row">
        {row.name}
        {detailLabel !== undefined && (
          <small className="public-rate-detail-inline">{detailLabel}: <PublicValue value={row.detail ?? null} /></small>
        )}
      </th>
      {detailLabel !== undefined && <td className="public-rate-detail-column"><PublicValue value={row.detail ?? null} /></td>}
      <td><PublicValue value={formatCount(locale, row.total)} /></td>
      <td><PublicValue value={formatCount(locale, row.positive)} /></td>
      <td>
        <PublicValue value={formatPercent(locale, row.pct)} />
        <span className="public-bar" aria-hidden="true" data-small={isSmallGroup(row.total) || undefined}>
          <i style={{ inlineSize: `${String(row.pct)}%`, background: chartVar(`risk-${riskLevel(row.pct)}`) }} />
        </span>
      </td>
    </tr>
  )
}

/** Name / (detail) / total / positive / share table used for regions, provinces, commodities and toxins. */
export function PublicRateTable({ caption, labels, rows }: { caption: string; labels: Labels; rows: readonly PublicRateRow[] }) {
  const { locale } = useLocale()
  const t = publicCopy[locale]
  const tableId = useId()
  const [expanded, setExpanded] = useState(false)
  const hasDetail = labels.detail !== undefined
  const ranked = useMemo(() => rows.toSorted((a, b) => smallGroupLast(a.total, b.total) || b.pct - a.pct), [rows])
  return (
    <>
      {rows.length > visibleRows && (
        <button type="button" className="ws-control public-rate-toggle" aria-expanded={expanded} aria-controls={tableId}
          onClick={() => setExpanded((open) => !open)}>
          {fillTemplate(expanded ? t.showTop : t.showAll, {
            count: formatCount(locale, rows.length), limit: formatCount(locale, visibleRows), section: caption,
          })}
        </button>
      )}
      <table id={tableId} className="ws-table public-rate-table">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">{labels.name}</th>
            {hasDetail && <th scope="col" className="public-rate-detail-column">{labels.detail}</th>}
            <th scope="col">{labels.total}</th>
            <th scope="col">{t.positive}</th>
            <th scope="col">{t.rate}</th>
          </tr>
        </thead>
        <tbody>
          {(expanded ? ranked : ranked.slice(0, visibleRows)).map((row) => <RateRow key={row.key} row={row} detailLabel={labels.detail} />)}
        </tbody>
      </table>
    </>
  )
}
