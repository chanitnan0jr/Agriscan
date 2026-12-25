import { queryOptions } from '@tanstack/react-query'
import { z } from '../../shared/api/zod'
import { apiRequest } from '../../shared/api/client'

const count = z.int().nonnegative()
const percent = z.number().min(0).max(100)
const date = z.iso.date()
const names = z.array(z.string())
const breakdown = z.object({ sample_count: count, positive_count: count, positive_pct: percent })

const dashboard = z.object({
  schema_version: z.literal(2),
  data_scope: z.enum(['own_samples', 'lab_all_samples']),
  sections: z.object({
    filter_options: z.object({
      commodities: names, regions: names, provinces: names,
      date_range: z.object({ from: date, to: date }).nullable(),
    }),
    kpis: z.object({
      total_samples: count, positive_samples: count, positive_pct: percent,
      provinces_covered: count, active_toxins_detected: count,
    }),
    regional: z.object({
      provinces: z.array(breakdown.extend({
        region: z.string(), province: z.string(), dominant_toxin: z.string().nullable(), dominant_commodity: z.string(),
      })),
      regions: z.array(breakdown.extend({ region: z.string() })),
    }),
    commodities: z.object({ distribution: z.array(breakdown.extend({ commodity: z.string() })) }),
    toxins: z.object({
      distribution: z.array(z.object({
        toxin_code: z.string(), label: z.string(), tested_count: count, positive_count: count, positive_pct: percent,
      })),
    }),
    heatmap: z.object({
      regions: names, commodities: names,
      cells: z.array(z.object({ region: z.string(), commodity: z.string(), sample_count: count, positive_count: count, positive_pct: percent })),
    }),
    co_contamination: z.object({
      summary: z.object({
        avg_toxins_per_sample: z.number().nonnegative(), pct_two_plus: percent, pct_three_plus: percent,
        most_common_pair: z.string(),
      }),
      toxins_per_sample: z.object({ '1': count, '2': count, '3': count, '4+': count }),
      intersections: z.array(z.object({ toxins: names, sample_count: count, pct: percent })),
      network: z.object({
        nodes: z.array(z.object({ id: z.string(), label: z.string(), frequency: count })),
        links: z.array(z.object({ source: z.string(), target: z.string(), value: count })),
      }),
    }),
  }),
})

const readings = z.object({
  temperature_c: z.number().nullable(),
  relative_humidity_pct: z.number().nullable(),
  precipitation_mm_hour: z.number().nullable(),
  soil_temperature_c: z.number().nullable(),
})

export const weatherSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('unavailable'), data: z.null() }),
  z.object({
    status: z.enum(['fresh', 'stale']),
    data: z.object({
      location: z.object({ label: z.string() }),
      window: z.object({ start: date, end: date, max_days: z.int().positive(), capped: z.boolean() }).optional(),
      summary: readings.extend({ precipitation_total_mm: z.number().nullable() }),
      points: z.array(readings.extend({ date })),
    }),
  }),
])

export const DASHBOARD_ACTION = 'dashboard:view_internal'
export type DashboardSections = z.infer<typeof dashboard>['sections']
export type DashboardScope = z.infer<typeof dashboard>['data_scope']
export type WeatherResponse = z.infer<typeof weatherSchema>

const dashboardPath = '/api/v1/dashboard'
const requestTimeout = 25_000

export async function getDashboard(criteria: string, scope: DashboardScope, token: string, signal: AbortSignal) {
  const query = criteria ? '?' + criteria : ''
  const payload = await apiRequest(dashboardPath + query, {
    accessToken: token, signal: AbortSignal.any([signal, AbortSignal.timeout(requestTimeout)]),
  })
  const result = dashboard.parse(payload)
  if (result.data_scope !== scope) throw new Error('Dashboard response scope mismatch')
  return result.sections
}

export async function getWeather(criteria: string, token: string, signal: AbortSignal): Promise<WeatherResponse> {
  const query = criteria ? '?' + criteria : ''
  const payload = await apiRequest(dashboardPath + '/weather' + query, {
    accessToken: token, signal: AbortSignal.any([signal, AbortSignal.timeout(requestTimeout)]),
  })
  return weatherSchema.parse(payload)
}

export function weatherQueryOptions(criteria: string, scope: DashboardScope, token: string) {
  return queryOptions({
    queryKey: ['dashboard-weather', scope, criteria],
    queryFn: ({ signal }) => getWeather(criteria, token, signal),
  })
}
