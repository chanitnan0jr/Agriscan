/** Chart colours live in Dashboard.css as `--dashboard-chart-<scale>-<level>`; code only picks the level. */
export const countLevels: readonly number[] = [1, 2, 3, 4, 5]
export const heatLegend: readonly number[] = [15, 30, 50, 75, 95]

export const chartVar = (name: string) => `var(--dashboard-chart-${name})`

/** For every `<Tooltip>`: the box of recharts is white, also in the dark theme, and its text takes the colours of the bars. */
export const chartTooltip = {
  contentStyle: { background: 'var(--color-surface)', border: '1px solid var(--ws-border-strong)', borderRadius: 8, color: 'var(--color-body)' },
  itemStyle: { color: 'var(--color-body)' },
  cursor: { stroke: chartVar('outline'), fill: chartVar('grid') },
}

export function rateLevel(pct: number) {
  if (pct >= 75) return 4
  if (pct >= 50) return 3
  return pct >= 25 ? 2 : 1
}

/** Level of a positive count relative to the largest count on the map (count must be above zero). */
export function countLevel(count: number, max: number) {
  return Math.min(5, Math.max(1, Math.ceil(5 * count / max)))
}

export function heatLevel(pct: number) {
  if (pct > 75) return 4
  if (pct > 50) return 3
  if (pct > 30) return 2
  return pct > 15 ? 1 : 0
}
