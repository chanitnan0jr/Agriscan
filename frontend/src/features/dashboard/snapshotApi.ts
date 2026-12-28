import { focusManager, queryOptions, type QueryState } from '@tanstack/react-query'
import { z } from '../../shared/api/zod'
import { weatherSchema } from './dashboardApi'

const SNAPSHOT_CACHE_NAME = 'agriscan-public-snapshot-v2'
const SNAPSHOT_TIMEOUT_MS = 15_000
const SNAPSHOT_RETRY_MS = 5 * 60_000
const MAX_TIMER_DELAY_MS = 2_147_483_646 // Query adds 1 ms to its stale timeout.

const count = z.int().nonnegative()
const percent = z.number().min(0).max(100)
const isoDate = z.iso.date()
const isoDatetime = z.iso.datetime({ offset: true })
const names = z.array(z.string())

const publicManifestSchema = z.strictObject({
  schema_version: z.literal(2),
  snapshot_id: z.string().min(1),
  generated_at: isoDatetime,
  expires_at: isoDatetime,
  snapshot_url: z.string().min(1),
  checksum_sha256: z.string().regex(/^[0-9a-fA-F]{64}$/),
})

const publicKpisSchema = z.strictObject({
  total_samples: count,
  positive_samples: count,
  positive_pct: percent,
  provinces_covered: count,
  active_toxins_detected: count,
})

const publicProvinceSchema = z.strictObject({
  region: z.string(),
  province: z.string().min(1),
  sample_count: count,
  positive_count: count,
  positive_pct: percent,
  dominant_toxin: z.string().min(1),
  dominant_commodity: z.string().min(1),
})

const publicRegionSchema = z.strictObject({
  region: z.string().min(1),
  sample_count: count,
  positive_count: count,
  positive_pct: percent,
})

const publicCommoditySchema = z.strictObject({
  commodity: z.string().min(1),
  sample_count: count,
  positive_count: count,
  positive_pct: percent,
})

const publicToxinSchema = z.strictObject({
  toxin_code: z.string().min(1),
  label: z.string().min(1),
  tested_count: count,
  positive_count: count,
  positive_pct: percent,
})

const publicHeatmapCellSchema = z.strictObject({
  region: z.string().min(1),
  commodity: z.string().min(1),
  sample_count: count,
  positive_count: count,
  positive_pct: percent,
})

const publicCoSummarySchema = z.strictObject({
  avg_toxins_per_sample: z.number().nonnegative(),
  pct_two_plus: percent,
  pct_three_plus: percent,
  most_common_pair: z.string().min(1),
})

const toxinsPerSampleBucketsSchema = z.strictObject({
  '1': count,
  '2': count,
  '3': count,
  '4+': count,
})

const publicSnapshotSchema = z.strictObject({
  schema_version: z.literal(2),
  snapshot_id: z.string().min(1),
  generated_at: isoDatetime,
  data_through: isoDatetime.nullable(),
  expires_at: isoDatetime,
  sections: z.strictObject({
    filter_options: z.strictObject({
      commodities: names,
      regions: names,
      provinces: names,
      date_range: z.strictObject({ from: isoDate, to: isoDate }).nullable(),
    }),
    kpis: publicKpisSchema,
    regional: z.strictObject({
      provinces: z.array(publicProvinceSchema),
      regions: z.array(publicRegionSchema),
      suppressed_count: z.literal(0),
    }),
    commodities: z.strictObject({
      distribution: z.array(publicCommoditySchema),
      suppressed_count: z.literal(0),
    }),
    toxins: z.strictObject({
      distribution: z.array(publicToxinSchema),
    }),
    heatmap: z.strictObject({
      regions: names,
      commodities: names,
      cells: z.array(publicHeatmapCellSchema),
    }),
    co_contamination: z.strictObject({
      summary: publicCoSummarySchema,
      toxins_per_sample: toxinsPerSampleBucketsSchema,
      intersections: z.array(z.strictObject({
        toxins: names,
        sample_count: count,
        pct: percent,
      })),
      network: z.strictObject({
        nodes: z.array(z.strictObject({ id: z.string().min(1), label: z.string().min(1), frequency: count })),
        links: z.array(z.strictObject({ source: z.string().min(1), target: z.string().min(1), value: count })),
      }),
    }),
  }),
  weather: weatherSchema.nullable(),
})

const cachedEnvelopeSchema = z.strictObject({
  manifest: publicManifestSchema,
  bodyText: z.string().min(1),
})

export type PublicManifest = z.infer<typeof publicManifestSchema>
export type PublicSnapshot = z.infer<typeof publicSnapshotSchema>
export type PublicProvince = z.infer<typeof publicProvinceSchema>
export type PublicRegion = z.infer<typeof publicRegionSchema>
export type PublicSnapshotFreshness = 'fresh' | 'stale'
export type PublicSnapshotSource = 'network' | 'cache'

export type PublicSnapshotResult = {
  snapshot: PublicSnapshot
  manifest: PublicManifest
  source: PublicSnapshotSource
  freshness: PublicSnapshotFreshness
}

class SnapshotUnavailableError extends Error {}

const memoryCache = new Map<string, { manifest: PublicManifest; bodyText: string }>()

export function clearSnapshotMemoryCache() {
  memoryCache.clear()
}

export function getConfiguredSnapshotUrl(): string {
  return (import.meta.env.VITE_SNAPSHOT_URL ?? '').trim()
}

export function getSnapshotFreshness(snapshot: Pick<PublicSnapshot, 'expires_at'>, nowMs = Date.now()): PublicSnapshotFreshness {
  const expiresMs = Date.parse(snapshot.expires_at)
  return nowMs > expiresMs ? 'stale' : 'fresh'
}

function resolveSnapshotBaseUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim()
  if (!trimmed) throw new Error('Public snapshot URL is not configured')
  const base = new URL(trimmed, globalThis.location.href)
  if (base.protocol !== 'http:' && base.protocol !== 'https:') {
    throw new Error('Public snapshot URL must use HTTP or HTTPS')
  }
  if (!base.pathname.endsWith('/')) base.pathname += '/'
  base.search = ''
  base.hash = ''
  return base
}

function resolveVerifiedSnapshotUrl(snapshotUrlValue: string, manifestUrl: URL, baseUrl: URL): URL {
  const resolved = new URL(snapshotUrlValue, manifestUrl)
  const versionsPrefix = baseUrl.pathname + 'versions/'
  const hasFilename = resolved.pathname.startsWith(versionsPrefix) &&
    resolved.pathname.length > versionsPrefix.length &&
    !resolved.pathname.endsWith('/')
  if (resolved.origin !== baseUrl.origin || !hasFilename || resolved.search || resolved.hash) {
    throw new Error('Snapshot URL must resolve cleanly under the versions prefix')
  }
  return resolved
}

async function fetchSnapshotResponse(url: URL, signal: AbortSignal | undefined): Promise<Response> {
  const timeout = AbortSignal.timeout(SNAPSHOT_TIMEOUT_MS)
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
  let response: Response
  try {
    response = await fetch(url, {
      credentials: 'omit',
      redirect: 'error',
      headers: { Accept: 'application/json' },
      signal: combined,
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new SnapshotUnavailableError(error instanceof Error ? error.message : 'Network failure')
  }
  if (response.status === 429 || response.status >= 500) {
    throw new SnapshotUnavailableError(`Snapshot endpoint returned ${String(response.status)}`)
  }
  if (!response.ok) {
    throw new Error(`Snapshot endpoint returned ${String(response.status)}`)
  }
  const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
  if (!contentType.includes('application/json')) {
    throw new Error('Snapshot endpoint returned a non-JSON payload')
  }
  return response
}

async function computeSha256Hex(data: BufferSource): Promise<string> {
  const cryptoApi: { subtle?: SubtleCrypto } | undefined = globalThis.crypto
  const subtle = cryptoApi?.subtle
  if (!subtle) throw new Error('Web Crypto API is unavailable')
  const digest = await subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function verifyAndParseSnapshot(bodyText: string, digestHex: string, manifest: PublicManifest): PublicSnapshot {
  if (digestHex !== manifest.checksum_sha256.toLowerCase()) {
    throw new Error('Snapshot checksum mismatch')
  }
  const parsedJson: unknown = JSON.parse(bodyText)
  const snapshot = publicSnapshotSchema.parse(parsedJson)
  if (
    snapshot.snapshot_id !== manifest.snapshot_id ||
    snapshot.generated_at !== manifest.generated_at ||
    snapshot.expires_at !== manifest.expires_at
  ) {
    throw new Error('Snapshot metadata does not match manifest')
  }
  return snapshot
}

async function writeVerifiedCache(cacheKey: string, manifest: PublicManifest, bodyText: string) {
  memoryCache.set(cacheKey, { manifest, bodyText })
  if (typeof globalThis.caches === 'undefined') return
  try {
    const cache = await globalThis.caches.open(SNAPSHOT_CACHE_NAME)
    await cache.put(cacheKey, new Response(JSON.stringify({ manifest, bodyText }), {
      headers: { 'Content-Type': 'application/json' },
    }))
  } catch {
    // Ignore storage quota or restricted-origin CacheStorage errors after in-memory caching succeeds.
  }
}

async function readVerifiedCache(cacheKey: string, nowMs: number): Promise<PublicSnapshotResult | null> {
  try {
    let entry = memoryCache.get(cacheKey)
    if (!entry && typeof globalThis.caches !== 'undefined') {
      const cache = await globalThis.caches.open(SNAPSHOT_CACHE_NAME)
      const cached = await cache.match(cacheKey)
      if (!cached) return null
      entry = cachedEnvelopeSchema.parse(await cached.json())
    }
    if (!entry) return null
    const digest = await computeSha256Hex(new TextEncoder().encode(entry.bodyText))
    const snapshot = verifyAndParseSnapshot(entry.bodyText, digest, entry.manifest)
    return {
      snapshot,
      manifest: entry.manifest,
      source: 'cache',
      freshness: getSnapshotFreshness(snapshot, nowMs),
    }
  } catch {
    memoryCache.delete(cacheKey)
    return null
  }
}

export async function loadPublicSnapshot(
  rawBaseUrl: string,
  options?: { signal?: AbortSignal | undefined; nowMs?: number | undefined },
): Promise<PublicSnapshotResult> {
  const baseUrl = resolveSnapshotBaseUrl(rawBaseUrl)
  const nowMs = options?.nowMs ?? Date.now()
  const manifestUrl = new URL('manifest.json', baseUrl)
  try {
    const manifestResponse = await fetchSnapshotResponse(manifestUrl, options?.signal)
    const manifest = publicManifestSchema.parse(await manifestResponse.json())
    const snapshotUrl = resolveVerifiedSnapshotUrl(manifest.snapshot_url, manifestUrl, baseUrl)
    const snapshotResponse = await fetchSnapshotResponse(snapshotUrl, options?.signal)
    const rawBuffer = await snapshotResponse.arrayBuffer()
    const digestHex = await computeSha256Hex(rawBuffer)
    const bodyText = new TextDecoder().decode(rawBuffer)
    const snapshot = verifyAndParseSnapshot(bodyText, digestHex, manifest)
    await writeVerifiedCache(baseUrl.href, manifest, bodyText)
    return {
      snapshot,
      manifest,
      source: 'network',
      freshness: getSnapshotFreshness(snapshot, nowMs),
    }
  } catch (error) {
    if (error instanceof SnapshotUnavailableError && !options?.signal?.aborted) {
      const cached = await readVerifiedCache(baseUrl.href, nowMs)
      if (cached) return cached
    }
    throw error
  }
}

function snapshotStaleAt(snapshot: PublicSnapshot): number {
  return Date.parse(snapshot.expires_at) + 1
}

function nextSnapshotRefresh({ data, dataUpdatedAt, errorUpdatedAt }: QueryState<PublicSnapshotResult>): number | null {
  if (!data) return null
  const staleAt = snapshotStaleAt(data.snapshot)
  const lastAttemptAt = Math.max(dataUpdatedAt, errorUpdatedAt)
  return staleAt > lastAttemptAt ? Math.min(staleAt, lastAttemptAt + MAX_TIMER_DELAY_MS) : lastAttemptAt + SNAPSHOT_RETRY_MS
}

function isRefreshDue({ state }: { state: QueryState<PublicSnapshotResult> }): boolean {
  return (nextSnapshotRefresh(state) ?? 0) <= Date.now()
}

export function publicSnapshotQueryOptions(snapshotUrl: string) {
  return queryOptions({
    queryKey: ['public-dashboard-snapshot', snapshotUrl],
    queryFn: ({ signal }) => loadPublicSnapshot(snapshotUrl, { signal }),
    retry: false,
    // A file that lasts longer than a browser timer is asked for again before it expires.
    staleTime: ({ state: { data, dataUpdatedAt } }) =>
      data ? Math.min(MAX_TIMER_DELAY_MS, snapshotStaleAt(data.snapshot) - dataUpdatedAt) : 0,
    refetchInterval: ({ state }) => {
      const nextRefresh = nextSnapshotRefresh(state)
      if (nextRefresh === null) return false
      // A skipped poll keeps its interval while the tab is hidden.
      return Math.min(MAX_TIMER_DELAY_MS, Math.max(1_000, nextRefresh - Date.now()))
    },
    refetchOnWindowFocus: isRefreshDue,
    refetchOnReconnect: (query) => focusManager.isFocused() && isRefreshDue(query),
  })
}
