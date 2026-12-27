import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { chartTooltip, chartVar, countLevel, heatLegend, heatLevel, rateLevel } from './chartColors'

const chartCss = readFileSync(resolve(import.meta.dirname, 'chartTokens.css'), 'utf8')
const workspaceCss = readFileSync(resolve(import.meta.dirname, '../../shared/ui/workspace.css'), 'utf8')

function varsOf(css: string, selector: string): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const vars: Record<string, string> = {}
  for (const block of css.matchAll(new RegExp(`^${escaped}\\s*\\{([^}]*)\\}`, 'gm'))) {
    for (const decl of (block[1] ?? '').split(';')) {
      const colon = decl.indexOf(':')
      if (colon < 0) continue
      const prop = decl.slice(0, colon).trim()
      const value = decl.slice(colon + 1).trim()
      if (prop.startsWith('--') && value) vars[prop] = value
    }
  }
  return vars
}

function channel(rgb: number[]) {
  return rgb.map((value) => value / 255).map((s) => s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4)
}

function luminance(hex: string) {
  const [r = 0, g = 0, b = 0] = channel([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string) {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

it('builds a CSS variable reference for a chart scale level', () => {
  expect(chartVar('rate-3')).toBe('var(--dashboard-chart-rate-3)')
})

it.each([[0, 1], [24.9, 1], [25, 2], [49.9, 2], [50, 3], [74.9, 3], [75, 4], [100, 4]] as const)(
  'puts a %s%% detection rate in rate level %s', (pct, level) => expect(rateLevel(pct)).toBe(level),
)

it.each([[1, 10, 1], [2, 10, 1], [3, 10, 2], [5, 10, 3], [7, 10, 4], [8, 10, 4], [9, 10, 5], [10, 10, 5]] as const)(
  'scales %s of %s positives to count level %s', (count, max, level) => expect(countLevel(count, max)).toBe(level),
)

it.each([[15, 0], [16, 1], [30, 1], [31, 2], [50, 2], [51, 3], [75, 3], [76, 4]] as const)(
  'puts %s%% in heat level %s with exclusive lower bounds', (pct, level) => expect(heatLevel(pct)).toBe(level),
)

it('maps each legend step to its own heat level', () => {
  expect(heatLegend.map(heatLevel)).toEqual([0, 1, 2, 3, 4])
})

it('writes chart tooltips in the text colour on the surface, readable in both themes', () => {
  expect(chartTooltip.contentStyle).toEqual({ background: 'var(--color-surface)', border: '1px solid var(--ws-border-strong)', borderRadius: 8, color: 'var(--color-body)' })
  expect(chartTooltip.itemStyle).toEqual({ color: 'var(--color-body)' })
  for (const shell of ['.ws-shell', '.app-dark .ws-shell']) {
    const vars = varsOf(workspaceCss, shell)
    expect(contrast(vars['--color-body'] ?? '', vars['--color-surface'] ?? ''), shell).toBeGreaterThanOrEqual(7)
  }
})

it('computes WCAG contrast ratios from hex colours', () => {
  expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5)
  expect(contrast('#ffffff', '#767676')).toBeCloseTo(4.54, 2)
})

it.each([
  ['light', '.ws-shell'],
  ['dark', '.app-dark .ws-shell'],
] as const)('gives network name ink 4.5:1 on every node colour and nodes 3:1 on the surface in %s theme', (_theme, shellSelector) => {
  const vars = varsOf(chartCss, shellSelector)
  const surface = varsOf(workspaceCss, shellSelector)['--color-surface']
  const ink = vars['--dashboard-chart-node-ink']
  expect(ink).toMatch(/^#[0-9a-f]{6}$/i)
  expect(surface).toMatch(/^#[0-9a-f]{6}$/i)

  for (let index = 1; index <= 6; index++) {
    const node = vars[`--dashboard-chart-node-${index}`]
    expect(node).toBeDefined()
    expect(contrast(ink ?? '', node ?? ''), `ink on node ${index} (${node})`).toBeGreaterThanOrEqual(4.5)
    expect(contrast(node ?? '', surface ?? ''), `node ${index} (${node}) on surface ${surface}`).toBeGreaterThanOrEqual(3)
  }
})
