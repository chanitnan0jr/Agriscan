import { useId, useState } from 'react'
import { useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import type { DashboardSections } from './dashboardApi'
import './UpSetPlot.css'

type Combination = DashboardSections['co_contamination']['intersections'][number]

const MAX_COLUMNS = 12
const keyOf = ({ toxins }: Combination) => toxins.join('+')
const nameOf = ({ toxins }: Combination) => toxins.join(' + ')

/** UpSet plot of the exact toxin combinations: one column per combination, one row per toxin. */
export default function UpSetPlot({ rows }: { rows: Combination[] }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const [selected, setSelected] = useState('')
  const shown = rows.slice(0, MAX_COLUMNS)
  const current = shown.find((row) => keyOf(row) === selected) ?? shown[0]
  return (
    <section aria-labelledby="dashboard-common" className="db-common">
      <div>
        <h3 className="db-sub-title" id="dashboard-common">{t.commonTitle}</h3>
        <p className="db-sub-note">{t.commonNote}</p>
      </div>
      {current ? (
        <>
          <Plot shown={shown} current={current} onSelect={setSelected} />
          {rows.length > MAX_COLUMNS && <p className="db-sub-note">{t.upsetMore.replace('{n}', new Intl.NumberFormat(locale).format(MAX_COLUMNS))}</p>}
          <CombinationTable shown={shown} />
        </>
      ) : <p className="db-empty">{t.unavailableSection}</p>}
    </section>
  )
}

/** Toxins of the shown combinations, those in the most samples first, ties by name. */
function toxinOrder(shown: Combination[]) {
  const samples = new Map<string, number>()
  for (const { toxins, sample_count } of shown) {
    for (const toxin of toxins) samples.set(toxin, (samples.get(toxin) ?? 0) + sample_count)
  }
  return [...samples].sort(([a, x], [b, y]) => y - x || a.localeCompare(b)).map(([toxin]) => toxin)
}

function Plot({ shown, current, onSelect }: { shown: Combination[]; current: Combination; onSelect: (key: string) => void }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const number = new Intl.NumberFormat(locale)
  const group = useId()
  const toxins = toxinOrder(shown)
  const largest = shown.reduce((max, row) => Math.max(max, row.sample_count), 0)
  const describe = (template: string, row: Combination) =>
    template.replace('{combo}', nameOf(row)).replace('{n}', number.format(row.sample_count)).replace('{pct}', number.format(row.pct))
  return (
    <>
      <div className="upset-frame">
        <div className="upset-plot">
          <div className="upset-toxins" data-testid="upset-toxins" aria-hidden="true">
            {toxins.map((toxin) => <span key={toxin} data-member={current.toxins.includes(toxin) || undefined}>{toxin}</span>)}
          </div>
          <fieldset className="upset-columns">
            <legend className="sr-only">{t.upsetLegend}</legend>
            {shown.map((row) => {
              const key = keyOf(row)
              return (
                <label key={key} className="upset-column" data-selected={row === current || undefined} onPointerEnter={() => onSelect(key)}>
                  <input type="radio" className="sr-only" name={group} checked={row === current} onChange={() => onSelect(key)} />
                  <span className="sr-only">{describe(t.upsetOption, row)}</span>
                  <span className="upset-track" aria-hidden="true">
                    <span className="upset-bar" style={{ height: (largest === 0 ? 0 : 100 * row.sample_count / largest) + '%' }}>
                      <span>{number.format(row.sample_count)}</span>
                    </span>
                  </span>
                  <Matrix toxins={toxins} members={row.toxins} />
                </label>
              )
            })}
          </fieldset>
        </div>
      </div>
      <p className="upset-selected">{describe(t.upsetSelected, current)}</p>
    </>
  )
}

function Matrix({ toxins, members }: { toxins: string[]; members: string[] }) {
  const filled = toxins.flatMap((toxin, index) => members.includes(toxin) ? [index] : [])
  const first = Math.min(...filled)
  const span = Math.max(...filled) - first
  return (
    <span className="upset-matrix" aria-hidden="true">
      {span > 0 && <span className="upset-link" style={{ top: `calc(var(--upset-row) * ${first + 0.5})`, height: `calc(var(--upset-row) * ${span})` }} />}
      {toxins.map((toxin) => <i key={toxin} className="upset-cell" data-cell={toxin} data-member={members.includes(toxin) || undefined} />)}
    </span>
  )
}

function CombinationTable({ shown }: { shown: Combination[] }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const number = new Intl.NumberFormat(locale)
  return (
    <details className="upset-details">
      <summary>{t.upsetTable}</summary>
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex, jsx-a11y/prefer-tag-over-role -- Keyboard users scroll the table inside its disclosure. */}
      <div className="upset-table-scroll" role="group" aria-label={t.commonTitle} tabIndex={0}>
        <table className="upset-table">
          <thead>
            <tr><th scope="col">{t.upsetRank}</th><th scope="col">{t.upsetCombination}</th><th scope="col">{t.samples}</th><th scope="col">{t.upsetShare}</th></tr>
          </thead>
          <tbody>
            {shown.map((row, index) => (
              <tr key={keyOf(row)}>
                <td>{number.format(index + 1)}</td>
                <th scope="row">{nameOf(row)}</th>
                <td>{number.format(row.sample_count)}</td>
                <td>{number.format(row.pct)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}
