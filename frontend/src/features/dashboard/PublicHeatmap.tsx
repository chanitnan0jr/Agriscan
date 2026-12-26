import { useLocale } from '../../shared/i18n/locale'
import type { PublicSnapshot } from './snapshotApi'
import { formatCount, formatPercent, publicCopy } from './publicCopy'
import { PublicTableScroll } from './PublicTableScroll'
import { PublicValue } from './PublicValue'

type Heatmap = PublicSnapshot['sections']['heatmap']

const levelLimits = [0, 10, 25, 50] as const

/** Colour bucket 0–4 for a positive share. */
function heatLevel(pct: number): number {
  const index = levelLimits.findIndex((limit) => pct <= limit)
  return index === -1 ? levelLimits.length : index
}

export function PublicHeatmap({ heatmap }: { heatmap: Heatmap }) {
  const { locale } = useLocale()
  const t = publicCopy[locale]
  const byCell = new Map(heatmap.cells.map((cell) => [`${cell.region}\u0000${cell.commodity}`, cell]))
  return (
    <PublicTableScroll label={t.heatmap} className="public-heatmap">
        <thead>
          <tr>
            <th scope="col">{t.region}</th>
            {heatmap.commodities.map((commodity) => <th key={commodity} scope="col">{commodity}</th>)}
          </tr>
        </thead>
        <tbody>
          {heatmap.regions.map((region) => (
            <tr key={region}>
              <th scope="row">{region}</th>
              {heatmap.commodities.map((commodity) => {
                const cell = byCell.get(`${region}\u0000${commodity}`)
                return (
                  <td key={commodity} data-level={cell && heatLevel(cell.positive_pct)}>
                    <PublicValue value={cell ? formatPercent(locale, cell.positive_pct) : null} />
                    {cell && <small> n={formatCount(locale, cell.sample_count)}</small>}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </PublicTableScroll>
  )
}
