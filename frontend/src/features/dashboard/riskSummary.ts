import { rateLevel } from './chartColors'
import type { dashboardCopy } from './copy'
import type { DashboardSections } from './dashboardApi'

type Copy = (typeof dashboardCopy)['en']
type CommodityRow = DashboardSections['commodities']['distribution'][number]
type ToxinRow = DashboardSections['toxins']['distribution'][number]

/**
 * The one risk rule for the internal dashboard (map fill, legend, ranking, summary pills).
 * `none` is exactly 0%; Low < 25, Medium >= 25, High >= 50, Critical >= 75.
 */
const levels = ['none', 'low', 'medium', 'high', 'critical'] as const
export type RiskLevel = (typeof levels)[number]
/** None to Critical, for legends that list every level. */
export const riskLevels: readonly RiskLevel[] = levels

/** Groups under this many samples are marked on both maps and in the internal dashboard, and never ranked there. The public page still shows their numbers. */
export const MIN_GROUP_SIZE = 5
export const isSmallGroup = (sampleCount: number) => sampleCount < MIN_GROUP_SIZE
/** For a sort: small groups after the others. */
export const smallGroupLast = (a: number, b: number) => Number(isSmallGroup(a)) - Number(isSmallGroup(b))

export const riskLevel = (pct: number): RiskLevel => pct <= 0 ? 'none' : levels[rateLevel(pct)] as RiskLevel

/** Highest detection rate among groups with enough samples; ties go to the larger group, then the name. */
export function highestRiskCommodity(rows: readonly CommodityRow[]): CommodityRow | undefined {
  return rows
    .filter((row) => !isSmallGroup(row.sample_count))
    .reduce<CommodityRow | undefined>((best, row) => best && compareRisk(best, row) <= 0 ? best : row, undefined)
}

const compareRisk = (a: CommodityRow, b: CommodityRow) =>
  b.positive_pct - a.positive_pct || b.sample_count - a.sample_count || a.commodity.localeCompare(b.commodity, 'en')

/** Top ten toxins by detection rate: groups of at least 5 tested samples first, then small groups; ties by more tested, then code. Does not mutate the API list. */
export function topMycotoxins(rows: readonly ToxinRow[]): ToxinRow[] {
  const byRate = (a: ToxinRow, b: ToxinRow) =>
    b.positive_pct - a.positive_pct || b.tested_count - a.tested_count || a.toxin_code.localeCompare(b.toxin_code, 'en')
  return rows.toSorted((a, b) => smallGroupLast(a.tested_count, b.tested_count) || byRate(a, b)).slice(0, 10)
}

const fill = (template: string, value: string) => template.replace('{x}', value)

/** Up to three sentences derived from the scoped aggregates; one sentence says there is nothing to report. */
export function riskDrivers(sections: DashboardSections, t: Copy, format: (value: number) => string) {
  const sentences: string[] = []
  const toxin = sections.toxins.distribution
    .filter((entry) => entry.positive_count > 0)
    .reduce<DashboardSections['toxins']['distribution'][number] | undefined>(
      (best, entry) => best && (best.positive_count > entry.positive_count
        || (best.positive_count === entry.positive_count && best.positive_pct >= entry.positive_pct)) ? best : entry, undefined)
  if (toxin) sentences.push(fill(t.driverToxin, toxin.label))
  const commodity = highestRiskCommodity(sections.commodities.distribution.filter((entry) => entry.positive_count > 0))
  if (commodity) sentences.push(fill(t.driverCommodity, commodity.commodity))
  const provinces = sections.regional.provinces.filter((entry) => entry.positive_count > 0).length
  if (provinces === 1) sentences.push(t.driverProvince)
  if (provinces > 1) sentences.push(fill(t.driverProvinces, format(provinces)))
  return sentences.length > 0 ? sentences : [t.driverNone]
}
