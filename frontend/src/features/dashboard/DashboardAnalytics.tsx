import { useId, useState, type CSSProperties, type ReactNode } from 'react'
import { useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'
import type { DashboardSections } from './dashboardApi'

const bucketKeys = ['1', '2', '3', '4+'] as const

type Metric = { name: string; base: number; positives: number; rate: number }

function Panel({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return (
    <section className="dash-panel" aria-labelledby={id}>
      <h2 id={id} className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  )
}

function Breakdown({ title, data, baseLabel }: { title: string; data: Metric[]; baseLabel: string }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const number = new Intl.NumberFormat(locale)
  return (
    <Panel title={title}>
      {data.length === 0 ? <p className="mt-3 text-muted">{t.unavailableSection}</p> : (
        <div className="mt-3 max-h-80 overflow-auto">
          <table className="dash-table">
            <thead><tr>
              <th scope="col">{title}</th><th scope="col">{baseLabel}</th>
              <th scope="col">{t.detected}</th><th scope="col" className="min-w-24">{t.rate}</th>
            </tr></thead>
            <tbody>{data.map((item) => <BreakdownRow key={item.name} item={item} number={number} />)}</tbody>
          </table>
        </div>
      )}
    </Panel>
  )
}

function BreakdownRow({ item, number }: { item: Metric; number: Intl.NumberFormat }) {
  return (
    <tr>
      <th scope="row" className="font-medium">{item.name}</th>
      <td className="tabular-nums">{number.format(item.base)}</td>
      <td className="tabular-nums">{number.format(item.positives)}</td>
      <td>
        <span className="block tabular-nums">{number.format(item.rate)}%</span>
        <meter aria-hidden="true" min={0} max={100} value={item.rate} className="block h-2 w-full accent-brand" />
      </td>
    </tr>
  )
}

function Heatmap({ data }: { data: DashboardSections['heatmap'] }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const number = new Intl.NumberFormat(locale)
  const cells = new Map(data.cells.map((cell) => [JSON.stringify([cell.region, cell.commodity]), cell]))

  return (
    <Panel title={t.heatmap}>
      {data.cells.length === 0 ? <p className="mt-3 text-muted">{t.unavailableSection}</p> : (
        <div className="mt-3 overflow-auto">
          <table className="dash-table">
            <thead><tr>
              <th scope="col">{t.region}</th>
              {data.commodities.map((item) => <th key={item} scope="col">{item}</th>)}
            </tr></thead>
            <tbody>{data.regions.map((region) => (
              <HeatmapRow key={region} region={region} commodities={data.commodities} cells={cells} number={number} />
            ))}</tbody>
          </table>
        </div>
      )}
    </Panel>
  )
}

function HeatmapRow({ region, commodities, cells, number }: {
  region: string
  commodities: readonly string[]
  cells: ReadonlyMap<string, DashboardSections['heatmap']['cells'][number]>
  number: Intl.NumberFormat
}) {
  return (
    <tr>
      <th scope="row">{region}</th>
      {commodities.map((item) => {
        const cell = cells.get(JSON.stringify([region, item]))
        if (!cell) return <td key={item} className="text-muted">—</td>
        const style: CSSProperties & { '--dash-rate': string } = { '--dash-rate': cell.positive_pct + '%' }
        return <td key={item} className="dash-heat tabular-nums" style={style}>
          {number.format(cell.positive_pct)}% <span className="text-xs text-muted">({number.format(cell.sample_count)})</span>
        </td>
      })}
    </tr>
  )
}

function CoContamination({ data }: { data: DashboardSections['co_contamination'] }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const number = new Intl.NumberFormat(locale)
  const summary = data.summary
  const metrics = [
    [t.average, number.format(summary.avg_toxins_per_sample)],
    [t.two, number.format(summary.pct_two_plus) + '%'],
    [t.three, number.format(summary.pct_three_plus) + '%'],
    [t.pair, summary.most_common_pair === 'None' ? t.none : summary.most_common_pair],
  ]
  function loadPairs() {
    const nodeLabels = new Map(data.network.nodes.map((node) => [node.id, node.label]))
    return data.network.links.map((row) => ({
      name: (nodeLabels.get(row.source) ?? row.source) + ' + ' + (nodeLabels.get(row.target) ?? row.target),
      value: number.format(row.value),
    }))
  }

  return (
    <Panel title={t.coContamination}>
      <dl className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {metrics.map(([label, value]) => <div key={label} className="rounded-md border border-brand/10 p-3">
          <dt className="text-xs text-muted">{label}</dt><dd className="mt-1 font-semibold">{value}</dd>
        </div>)}
      </dl>
      <h3 className="mt-4 text-sm font-semibold">{t.toxinCount}</h3>
      <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
        {bucketKeys.map((bucket) => <div key={bucket} className="flex gap-2 tabular-nums">
          <dt className="text-muted">{bucket}</dt><dd className="font-semibold">{number.format(data.toxins_per_sample[bucket])}</dd>
        </div>)}
      </dl>
      <div className="mt-4 grid min-w-0 gap-4 lg:grid-cols-2">
        <CoList title={t.intersections} loadItems={() => data.intersections.map((row) => ({
          name: row.toxins.join(' + '), value: number.format(row.sample_count) + ' · ' + number.format(row.pct) + '%',
        }))} />
        <CoList title={t.pairs} loadItems={loadPairs} />
      </div>
    </Panel>
  )
}

function CoList({ title, loadItems }: { title: string; loadItems: () => readonly { name: string; value: string }[] }) {
  const [open, setOpen] = useState(false)
  return (
    <details className="rounded-md border border-brand/10 p-3" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer font-semibold">{title}</summary>
      {open && <CoListContent items={loadItems()} />}
    </details>
  )
}

function CoListContent({ items }: { items: readonly { name: string; value: string }[] }) {
  const { locale } = useLocale()
  if (items.length === 0) return <p className="mt-2 text-muted">{dashboardCopy[locale].unavailableSection}</p>
  return (
    <dl className="mt-2 grid max-h-56 gap-2 overflow-y-auto">
      {items.map(({ name, value }) => <div key={name} className="flex justify-between gap-2 border-t border-brand/10 pt-2">
        <dt>{name}</dt><dd className="shrink-0 tabular-nums">{value}</dd>
      </div>)}
    </dl>
  )
}

export function DashboardAnalytics({ sections }: { sections: DashboardSections }) {
  const { locale } = useLocale()
  const t = dashboardCopy[locale]
  const commodities = sections.commodities.distribution.map((row) => ({
    name: row.commodity, base: row.sample_count, positives: row.positive_count, rate: row.positive_pct,
  }))
  const toxins = sections.toxins.distribution.map((row) => ({
    name: row.label + ' (' + row.toxin_code + ')', base: row.tested_count, positives: row.positive_count, rate: row.positive_pct,
  }))

  return (
    <>
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <Breakdown title={t.commodities} data={commodities} baseLabel={t.samples} />
        <Breakdown title={t.toxins} data={toxins} baseLabel={t.tested} />
      </div>
      <Heatmap data={sections.heatmap} />
      <CoContamination data={sections.co_contamination} />
    </>
  )
}
