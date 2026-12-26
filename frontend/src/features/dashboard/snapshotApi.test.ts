import { createHash } from 'node:crypto'
import { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ZodError } from 'zod'
import publicSnapshotFixture from './__fixtures__/publicSnapshot.json'
import {
  clearSnapshotMemoryCache,
  getConfiguredSnapshotUrl,
  getSnapshotFreshness,
  loadPublicSnapshot,
  publicSnapshotQueryOptions,
  type PublicSnapshot,
} from './snapshotApi'

function sha256(text: string) {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

type SnapshotIdentity = Pick<PublicSnapshot, 'snapshot_id' | 'generated_at' | 'expires_at'>

function manifestFor(snapshot: SnapshotIdentity, bodyText = JSON.stringify(snapshot), overrides: Record<string, unknown> = {}) {
  return {
    schema_version: 2,
    snapshot_id: snapshot.snapshot_id,
    generated_at: snapshot.generated_at,
    expires_at: snapshot.expires_at,
    snapshot_url: `https://cdn.example.test/v2/versions/${snapshot.snapshot_id}.json`,
    checksum_sha256: sha256(bodyText),
    ...overrides,
  }
}

function jsonResponse(body: string | unknown, status = 200, contentType: string | null = 'application/json; charset=utf-8') {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  const bytes = new TextEncoder().encode(text)
  const headers = contentType ? new Headers({ 'content-type': contentType }) : new Headers()
  return {
    ok: status >= 200 && status < 300,
    status,
    headers,
    json: async () => JSON.parse(text) as unknown,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  }
}

function createMemoryCacheStorage() {
  const buckets = new Map<string, Map<string, string>>()
  return {
    buckets,
    api: {
      open: async (name: string) => {
        let store = buckets.get(name)
        if (!store) {
          store = new Map<string, string>()
          buckets.set(name, store)
        }
        return {
          match: async (key: string) => {
            const saved = store.get(key)
            return saved ? { json: async () => JSON.parse(saved) as unknown } : undefined
          },
          put: async (key: string, response: Response) => {
            store.set(key, await response.text())
          },
        }
      },
    },
  }
}

beforeEach(() => {
  clearSnapshotMemoryCache()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('snapshotApi', () => {
  it('reads configured snapshot URL cleanly and evaluates snapshot freshness', () => {
    vi.stubEnv('VITE_SNAPSHOT_URL', undefined)
    expect(getConfiguredSnapshotUrl()).toBe('')
    vi.stubEnv('VITE_SNAPSHOT_URL', '')
    expect(getConfiguredSnapshotUrl()).toBe('')
    vi.stubEnv('VITE_SNAPSHOT_URL', '  https://cdn.example.test/v2  ')
    expect(getConfiguredSnapshotUrl()).toBe('https://cdn.example.test/v2')

    const expiresMs = Date.parse(publicSnapshotFixture.expires_at)
    expect(getSnapshotFreshness(publicSnapshotFixture, expiresMs)).toBe('fresh')
    expect(getSnapshotFreshness(publicSnapshotFixture, expiresMs + 1)).toBe('stale')
  })

  it('loads and verifies fresh and sample-free v2 snapshots without credentials or redirects', async () => {
    const cacheStorage = createMemoryCacheStorage()
    vi.stubGlobal('caches', cacheStorage.api)

    const bodyText = JSON.stringify(publicSnapshotFixture)
    const manifest = manifestFor(publicSnapshotFixture, bodyText)
    const emptySnapshot = {
      ...publicSnapshotFixture,
      snapshot_id: '20261125-070000Z-empty01',
      data_through: null,
      sections: {
        filter_options: { commodities: [], regions: [], provinces: [], date_range: null },
        kpis: { total_samples: 0, positive_samples: 0, positive_pct: 0, provinces_covered: 0, active_toxins_detected: 0 },
        regional: { provinces: [], regions: [], suppressed_count: 0 },
        commodities: { distribution: [], suppressed_count: 0 },
        toxins: { distribution: [] },
        heatmap: { regions: [], commodities: [], cells: [] },
        co_contamination: {
          summary: { avg_toxins_per_sample: 0, pct_two_plus: 0, pct_three_plus: 0, most_common_pair: 'None' },
          toxins_per_sample: { '1': 0, '2': 0, '3': 0, '4+': 0 },
          intersections: [],
          network: { nodes: [], links: [] },
        },
      },
      weather: null,
    }
    const emptyBody = JSON.stringify(emptySnapshot)
    const emptyManifest = manifestFor(emptySnapshot, emptyBody, {
      snapshot_url: `versions/${emptySnapshot.snapshot_id}.json`,
      checksum_sha256: sha256(emptyBody).toUpperCase(),
    })

    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(manifest))
      .mockResolvedValueOnce(jsonResponse(bodyText))
      .mockResolvedValueOnce(jsonResponse(emptyManifest))
      .mockResolvedValueOnce(jsonResponse(emptyBody))
    vi.stubGlobal('fetch', fetchMock)

    const freshResult = await loadPublicSnapshot('https://cdn.example.test/v2?ignored=1#hash', {
      nowMs: Date.parse('2026-11-25T07:00:00Z'),
    })
    expect(freshResult.source).toBe('network')
    expect(freshResult.freshness).toBe('fresh')
    expect(freshResult.snapshot.sections.kpis.total_samples).toBe(9)
    expect(freshResult.snapshot.sections.regional.provinces.map((row) => row.region)).toContain('')
    expect(freshResult.snapshot.sections.heatmap.cells[0]).toEqual(expect.objectContaining({ positive_count: expect.any(Number) }))
    expect(fetchMock).toHaveBeenNthCalledWith(1, new URL('https://cdn.example.test/v2/manifest.json'), expect.objectContaining({
      credentials: 'omit',
      redirect: 'error',
      headers: { Accept: 'application/json' },
    }))
    expect(fetchMock).toHaveBeenNthCalledWith(2, new URL(manifest.snapshot_url), expect.objectContaining({
      credentials: 'omit',
      redirect: 'error',
    }))

    const emptyResult = await loadPublicSnapshot('/snapshots/v2/', {
      nowMs: Date.parse('2026-11-25T12:00:00Z'),
    })
    expect(emptyResult.source).toBe('network')
    expect(emptyResult.freshness).toBe('stale')
    expect(emptyResult.snapshot.sections.kpis.total_samples).toBe(0)
    expect(emptyResult.snapshot.sections.co_contamination.toxins_per_sample).toEqual({ '1': 0, '2': 0, '3': 0, '4+': 0 })
    expect(emptyResult.snapshot.weather).toBeNull()
  })

  const weatherCases: [string, PublicSnapshot['weather']][] = [
    ['null weather', null],
    ['an unavailable weather envelope', { status: 'unavailable', data: null }],
    ['null weather readings', {
      status: 'stale',
      data: {
        location: { label: 'Bangkok' },
        summary: { temperature_c: null, relative_humidity_pct: null, precipitation_mm_hour: null, soil_temperature_c: null, precipitation_total_mm: null },
        points: [{ date: '2026-11-24', temperature_c: null, relative_humidity_pct: null, precipitation_mm_hour: null, soil_temperature_c: null }],
      },
    }],
  ]
  it.each(weatherCases)('accepts %s as the command can write it', async (_label, weather) => {
    const candidate = { ...publicSnapshotFixture, weather }
    const bodyText = JSON.stringify(candidate)
    const manifest = manifestFor(candidate, bodyText)
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse(manifest)).mockResolvedValueOnce(jsonResponse(bodyText))
    vi.stubGlobal('fetch', fetchMock)
    const result = await loadPublicSnapshot('https://cdn.example.test/v2/')
    expect(result.snapshot.weather).toEqual(weather)
  })

  it('accepts toxins that were found together, as links between nodes', async () => {
    const network = {
      nodes: [{ id: 'AFB1', label: 'Aflatoxin B1', frequency: 2 }, { id: 'DON', label: 'Deoxynivalenol', frequency: 1 }],
      links: [{ source: 'AFB1', target: 'DON', value: 1 }],
    }
    const sections = { ...publicSnapshotFixture.sections, co_contamination: { ...publicSnapshotFixture.sections.co_contamination, network } }
    const bodyText = JSON.stringify({ ...publicSnapshotFixture, sections })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse(manifestFor(publicSnapshotFixture, bodyText))).mockResolvedValueOnce(jsonResponse(bodyText)))
    const result = await loadPublicSnapshot('https://cdn.example.test/v2/')
    expect(result.snapshot.sections.co_contamination.network).toEqual(network)
  })

  const invalidCases: [string, unknown][] = [
    ['null kpis', { ...publicSnapshotFixture, sections: { ...publicSnapshotFixture.sections, kpis: null } }],
    ['null total_samples', { ...publicSnapshotFixture, sections: { ...publicSnapshotFixture.sections, kpis: { ...publicSnapshotFixture.sections.kpis, total_samples: null } } }],
    ['null province positive_count', { ...publicSnapshotFixture, sections: { ...publicSnapshotFixture.sections, regional: { ...publicSnapshotFixture.sections.regional, provinces: publicSnapshotFixture.sections.regional.provinces.map((row, i) => i === 0 ? { ...row, positive_count: null } : row) } } }],
    ['null province positive_pct', { ...publicSnapshotFixture, sections: { ...publicSnapshotFixture.sections, regional: { ...publicSnapshotFixture.sections.regional, provinces: publicSnapshotFixture.sections.regional.provinces.map((row, i) => i === 0 ? { ...row, positive_pct: null } : row) } } }],
    ['null dominant_toxin', { ...publicSnapshotFixture, sections: { ...publicSnapshotFixture.sections, regional: { ...publicSnapshotFixture.sections.regional, provinces: publicSnapshotFixture.sections.regional.provinces.map((row, i) => i === 0 ? { ...row, dominant_toxin: null } : row) } } }],
    ['null dominant_commodity', { ...publicSnapshotFixture, sections: { ...publicSnapshotFixture.sections, regional: { ...publicSnapshotFixture.sections.regional, provinces: publicSnapshotFixture.sections.regional.provinces.map((row, i) => i === 0 ? { ...row, dominant_commodity: null } : row) } } }],
    ['null province region', { ...publicSnapshotFixture, sections: { ...publicSnapshotFixture.sections, regional: { ...publicSnapshotFixture.sections.regional, provinces: publicSnapshotFixture.sections.regional.provinces.map((row, i) => i === 0 ? { ...row, region: null } : row) } } }],
    ['null region positive_count', { ...publicSnapshotFixture, sections: { ...publicSnapshotFixture.sections, regional: { ...publicSnapshotFixture.sections.regional, regions: publicSnapshotFixture.sections.regional.regions.map((row, i) => i === 0 ? { ...row, positive_count: null } : row) } } }],
    ['null regional suppressed_count', { ...publicSnapshotFixture, sections: { ...publicSnapshotFixture.sections, regional: { ...publicSnapshotFixture.sections.regional, suppressed_count: null } } }],
    ['null commodity positive_pct', { ...publicSnapshotFixture, sections: { ...publicSnapshotFixture.sections, commodities: { ...publicSnapshotFixture.sections.commodities, distribution: publicSnapshotFixture.sections.commodities.distribution.map((row, i) => i === 0 ? { ...row, positive_pct: null } : row) } } }],
    ['null commodities suppressed_count', { ...publicSnapshotFixture, sections: { ...publicSnapshotFixture.sections, commodities: { ...publicSnapshotFixture.sections.commodities, suppressed_count: null } } }],
    ['empty dominant_toxin', { ...publicSnapshotFixture, sections: { ...publicSnapshotFixture.sections, regional: { ...publicSnapshotFixture.sections.regional, provinces: publicSnapshotFixture.sections.regional.provinces.map((row, i) => i === 0 ? { ...row, dominant_toxin: '' } : row) } } }],
    ['empty dominant_commodity', { ...publicSnapshotFixture, sections: { ...publicSnapshotFixture.sections, regional: { ...publicSnapshotFixture.sections.regional, provinces: publicSnapshotFixture.sections.regional.provinces.map((row, i) => i === 0 ? { ...row, dominant_commodity: '' } : row) } } }],
    ['empty most_common_pair', { ...publicSnapshotFixture, sections: { ...publicSnapshotFixture.sections, co_contamination: { ...publicSnapshotFixture.sections.co_contamination, summary: { ...publicSnapshotFixture.sections.co_contamination.summary, most_common_pair: '' } } } }],
    ['withheld regions', { ...publicSnapshotFixture, sections: { ...publicSnapshotFixture.sections, regional: { ...publicSnapshotFixture.sections.regional, suppressed_count: 1 } } }],
    ['withheld commodities', { ...publicSnapshotFixture, sections: { ...publicSnapshotFixture.sections, commodities: { ...publicSnapshotFixture.sections.commodities, suppressed_count: 1 } } }],
    ['null toxin positive_count', { ...publicSnapshotFixture, sections: { ...publicSnapshotFixture.sections, toxins: { distribution: publicSnapshotFixture.sections.toxins.distribution.map((row, i) => i === 0 ? { ...row, positive_count: null } : row) } } }],
    ['missing heatmap positive_count', (() => {
      const [first, ...rest] = publicSnapshotFixture.sections.heatmap.cells
      if (!first) throw new Error('fixture has heatmap cells')
      const { positive_count: _omitted, ...withoutPositiveCount } = first
      return { ...publicSnapshotFixture, sections: { ...publicSnapshotFixture.sections, heatmap: { ...publicSnapshotFixture.sections.heatmap, cells: [withoutPositiveCount, ...rest] } } }
    })()],
    ['null heatmap positive_pct', { ...publicSnapshotFixture, sections: { ...publicSnapshotFixture.sections, heatmap: { ...publicSnapshotFixture.sections.heatmap, cells: publicSnapshotFixture.sections.heatmap.cells.map((row, i) => i === 0 ? { ...row, positive_pct: null } : row) } } }],
    ['extra heatmap cell field', { ...publicSnapshotFixture, sections: { ...publicSnapshotFixture.sections, heatmap: { ...publicSnapshotFixture.sections.heatmap, cells: publicSnapshotFixture.sections.heatmap.cells.map((row, i) => i === 0 ? { ...row, note: 'x' } : row) } } }],
    ['null co summary', { ...publicSnapshotFixture, sections: { ...publicSnapshotFixture.sections, co_contamination: { ...publicSnapshotFixture.sections.co_contamination, summary: null } } }],
    ['null most_common_pair', { ...publicSnapshotFixture, sections: { ...publicSnapshotFixture.sections, co_contamination: { ...publicSnapshotFixture.sections.co_contamination, summary: { ...publicSnapshotFixture.sections.co_contamination.summary, most_common_pair: null } } } }],
    ['null avg_toxins_per_sample', { ...publicSnapshotFixture, sections: { ...publicSnapshotFixture.sections, co_contamination: { ...publicSnapshotFixture.sections.co_contamination, summary: { ...publicSnapshotFixture.sections.co_contamination.summary, avg_toxins_per_sample: null } } } }],
    ['array toxins_per_sample', { ...publicSnapshotFixture, sections: { ...publicSnapshotFixture.sections, co_contamination: { ...publicSnapshotFixture.sections.co_contamination, toxins_per_sample: [] } } }],
    ['null toxins_per_sample bucket', { ...publicSnapshotFixture, sections: { ...publicSnapshotFixture.sections, co_contamination: { ...publicSnapshotFixture.sections.co_contamination, toxins_per_sample: { '1': 4, '2': 0, '3': 0, '4+': null } } } }],
    ['null intersection pct', { ...publicSnapshotFixture, sections: { ...publicSnapshotFixture.sections, co_contamination: { ...publicSnapshotFixture.sections.co_contamination, intersections: [{ toxins: ['AFB1'], sample_count: 1, pct: null }] } } }],
    ['unknown province field', { ...publicSnapshotFixture, sections: { ...publicSnapshotFixture.sections, regional: { ...publicSnapshotFixture.sections.regional, provinces: publicSnapshotFixture.sections.regional.provinces.map((row, i) => i === 0 ? { ...row, sample_ids: ['S-1'] } : row) } } }],
  ]
  it.each(invalidCases)('refuses a file with %s', async (_name, payload) => {
    const bodyText = JSON.stringify(payload)
    const manifest = manifestFor(publicSnapshotFixture, bodyText)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse(manifest)).mockResolvedValueOnce(jsonResponse(bodyText)))
    await expect(loadPublicSnapshot('https://cdn.example.test/v2/')).rejects.toThrow(ZodError)
  })

  it.each([
    'https://other-origin.example/v2/versions/a.json',
    'https://cdn.example.test/v2/other/a.json',
    'https://cdn.example.test/v2/versions/',
    'https://cdn.example.test/v2/versions/a.json?raw=1',
    'https://cdn.example.test/v2/versions/a.json#frag',
  ])('rejects snapshot_url %s that does not resolve under the versions prefix', async (snapshotUrl) => {
    const bodyText = JSON.stringify(publicSnapshotFixture)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse(manifestFor(publicSnapshotFixture, bodyText, { snapshot_url: snapshotUrl }))))
    await expect(loadPublicSnapshot('https://cdn.example.test/v2/')).rejects.toThrow('Snapshot URL must resolve cleanly under the versions prefix')
  })

  it('rejects invalid base URLs, HTTP errors, non-JSON responses, and missing Web Crypto', async () => {
    await expect(loadPublicSnapshot('   ')).rejects.toThrow('Public snapshot URL is not configured')
    await expect(loadPublicSnapshot('ftp://cdn.example.test/v2')).rejects.toThrow('Public snapshot URL must use HTTP or HTTPS')

    const bodyText = JSON.stringify(publicSnapshotFixture)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse({}, 404)))
    await expect(loadPublicSnapshot('https://cdn.example.test/v2/')).rejects.toThrow('Snapshot endpoint returned 404')

    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse('<html>nope</html>', 200, 'text/html')))
    await expect(loadPublicSnapshot('https://cdn.example.test/v2/')).rejects.toThrow('Snapshot endpoint returned a non-JSON payload')

    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse('{}', 200, null)))
    await expect(loadPublicSnapshot('https://cdn.example.test/v2/')).rejects.toThrow('Snapshot endpoint returned a non-JSON payload')

    vi.stubGlobal('crypto', {})
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(jsonResponse(manifestFor(publicSnapshotFixture, bodyText)))
      .mockResolvedValueOnce(jsonResponse(bodyText)))
    await expect(loadPublicSnapshot('https://cdn.example.test/v2/')).rejects.toThrow('Web Crypto API is unavailable')
  })

  it('verifies SHA-256 before JSON.parse, rejects strict schema/forbidden fields, and validates manifest metadata', async () => {
    const tamperedBody = '{invalid-json-payload'
    const validBody = JSON.stringify(publicSnapshotFixture)
    const manifest = manifestFor(publicSnapshotFixture, validBody)

    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(jsonResponse(manifest))
      .mockResolvedValueOnce(jsonResponse(tamperedBody)))
    await expect(loadPublicSnapshot('https://cdn.example.test/v2/')).rejects.toThrow('Snapshot checksum mismatch')

    const forbiddenBody = JSON.stringify({ ...publicSnapshotFixture, data_scope: 'lab_all_samples' })
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(jsonResponse(manifestFor(publicSnapshotFixture, forbiddenBody)))
      .mockResolvedValueOnce(jsonResponse(forbiddenBody)))
    await expect(loadPublicSnapshot('https://cdn.example.test/v2/')).rejects.toThrow()
  })

  it.each([
    { snapshot_id: 'other-id' },
    { generated_at: '2026-11-24T00:00:00Z' },
    { expires_at: '2026-11-27T00:00:00Z' },
  ])('rejects a body whose metadata disagrees with the manifest (%o)', async (override) => {
    const alteredBody = JSON.stringify({ ...publicSnapshotFixture, ...override })
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(jsonResponse(manifestFor(publicSnapshotFixture, alteredBody)))
      .mockResolvedValueOnce(jsonResponse(alteredBody)))
    await expect(loadPublicSnapshot('https://cdn.example.test/v2/')).rejects.toThrow('Snapshot metadata does not match manifest')
  })

  it('rethrows the outage when neither memory nor CacheStorage holds a snapshot', async () => {
    vi.stubGlobal('caches', createMemoryCacheStorage().api)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse({}, 503)))
    await expect(loadPublicSnapshot('https://cdn.example.test/v2/')).rejects.toThrow('Snapshot endpoint returned 503')
  })

  it('serves verified cached snapshot on 5xx, 429, or network failures, ignores cache errors, and respects aborts', async () => {
    const cacheStorage = createMemoryCacheStorage()
    vi.stubGlobal('caches', cacheStorage.api)

    const bodyText = JSON.stringify(publicSnapshotFixture)
    const manifest = manifestFor(publicSnapshotFixture, bodyText)
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(jsonResponse(manifest))
      .mockResolvedValueOnce(jsonResponse(bodyText)))

    await loadPublicSnapshot('https://cdn.example.test/v2/')

    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse({}, 503)))
    const fromMemory = await loadPublicSnapshot('https://cdn.example.test/v2/', {
      nowMs: Date.parse('2026-11-26T10:00:00Z'),
    })
    expect(fromMemory.source).toBe('cache')
    expect(fromMemory.freshness).toBe('stale')

    clearSnapshotMemoryCache()
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new TypeError('offline')))
    const fromCacheStorage = await loadPublicSnapshot('https://cdn.example.test/v2/', {
      nowMs: Date.parse('2026-11-25T07:00:00Z'),
    })
    expect(fromCacheStorage.source).toBe('cache')
    expect(fromCacheStorage.freshness).toBe('fresh')

    clearSnapshotMemoryCache()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse({}, 429)))
    const after429 = await loadPublicSnapshot('https://cdn.example.test/v2/')
    expect(after429.source).toBe('cache')

    clearSnapshotMemoryCache()
    const bucket = cacheStorage.buckets.get('agriscan-public-snapshot-v2')
    bucket?.set('https://cdn.example.test/v2/', JSON.stringify({
      manifest,
      bodyText: JSON.stringify({ ...publicSnapshotFixture, snapshot_id: 'corrupted' }),
    }))
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce('string-network-error'))
    await expect(loadPublicSnapshot('https://cdn.example.test/v2/')).rejects.toThrow('Network failure')

    bucket?.set('https://cdn.example.test/v2/', JSON.stringify({ invalid: true }))
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse({}, 500)))
    await expect(loadPublicSnapshot('https://cdn.example.test/v2/')).rejects.toThrow('Snapshot endpoint returned 500')

    clearSnapshotMemoryCache()
    vi.stubGlobal('caches', undefined)
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(jsonResponse(manifest))
      .mockResolvedValueOnce(jsonResponse(bodyText)))
    await loadPublicSnapshot('https://cdn.example.test/v2/')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse({}, 502)))
    expect((await loadPublicSnapshot('https://cdn.example.test/v2/')).source).toBe('cache')

    clearSnapshotMemoryCache()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse({}, 502)))
    await expect(loadPublicSnapshot('https://cdn.example.test/v2/')).rejects.toThrow('Snapshot endpoint returned 502')

    vi.stubGlobal('caches', { open: async () => { throw new Error('QuotaExceededError') } })
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(jsonResponse(manifest))
      .mockResolvedValueOnce(jsonResponse(bodyText)))
    const quotaSafe = await loadPublicSnapshot('https://cdn.example.test/v2/')
    expect(quotaSafe.source).toBe('network')

    clearSnapshotMemoryCache()
    const controller = new AbortController()
    vi.stubGlobal('fetch', vi.fn().mockImplementationOnce(async () => {
      controller.abort(new DOMException('Aborted', 'AbortError'))
      throw new DOMException('Aborted', 'AbortError')
    }))
    await expect(loadPublicSnapshot('https://cdn.example.test/v2/', { signal: controller.signal })).rejects.toThrow('Aborted')

    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(jsonResponse(manifest))
      .mockResolvedValueOnce(jsonResponse(bodyText)))
    const options = publicSnapshotQueryOptions('https://cdn.example.test/v2/')
    expect(options.queryKey).toEqual(['public-dashboard-snapshot', 'https://cdn.example.test/v2/'])
    const queried = await options.queryFn?.({
      client: undefined as never,
      queryKey: options.queryKey,
      signal: new AbortController().signal,
      meta: undefined,
    })
    expect(queried?.snapshot.snapshot_id).toBe(publicSnapshotFixture.snapshot_id)
  })

  it('accepts a numeric UTC offset in ISO datetimes', async () => {
    const snapshot = { ...publicSnapshotFixture, generated_at: '2026-11-25T13:00:00+07:00', expires_at: '2026-11-26T13:00:00+07:00' }
    const bodyText = JSON.stringify(snapshot)
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(jsonResponse(manifestFor(snapshot, bodyText)))
      .mockResolvedValueOnce(jsonResponse(bodyText)))
    const result = await loadPublicSnapshot('https://cdn.example.test/v2/')
    expect(result.source).toBe('network')
    expect(result.snapshot.snapshot_id).toBe(snapshot.snapshot_id)
  })

  it.each(['a'.repeat(65), 'a'.repeat(64) + 'z'])('rejects a manifest checksum that is not exactly 64 hex digits', async (checksum) => {
    const bodyText = JSON.stringify(publicSnapshotFixture)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse(manifestFor(publicSnapshotFixture, bodyText, { checksum_sha256: checksum }))))
    await expect(loadPublicSnapshot('https://cdn.example.test/v2/')).rejects.toThrow(/must match pattern/)
  })

  it('falls back to cache on an exact 500 status (inclusive boundary)', async () => {
    const bodyText = JSON.stringify(publicSnapshotFixture)
    const manifest = manifestFor(publicSnapshotFixture, bodyText)
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(jsonResponse(manifest))
      .mockResolvedValueOnce(jsonResponse(bodyText)))
    await loadPublicSnapshot('https://cdn.example.test/v2/')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse({}, 500)))
    expect((await loadPublicSnapshot('https://cdn.example.test/v2/')).source).toBe('cache')
  })

  it('rejects when Web Crypto is entirely absent', async () => {
    const bodyText = JSON.stringify(publicSnapshotFixture)
    vi.stubGlobal('crypto', undefined)
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(jsonResponse(manifestFor(publicSnapshotFixture, bodyText)))
      .mockResolvedValueOnce(jsonResponse(bodyText)))
    await expect(loadPublicSnapshot('https://cdn.example.test/v2/')).rejects.toThrow('Web Crypto API is unavailable')
  })

  it('does not fall back to cache when the manifest itself is invalid', async () => {
    const bodyText = JSON.stringify(publicSnapshotFixture)
    const manifest = manifestFor(publicSnapshotFixture, bodyText)
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(jsonResponse(manifest))
      .mockResolvedValueOnce(jsonResponse(bodyText)))
    await loadPublicSnapshot('https://cdn.example.test/v2/')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse({ invalid: true })))
    await expect(loadPublicSnapshot('https://cdn.example.test/v2/')).rejects.toThrow()
  })

  it('passes an aborted query signal through so the loader never falls back to cache', async () => {
    const bodyText = JSON.stringify(publicSnapshotFixture)
    const manifest = manifestFor(publicSnapshotFixture, bodyText)
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(jsonResponse(manifest))
      .mockResolvedValueOnce(jsonResponse(bodyText)))
    await loadPublicSnapshot('https://cdn.example.test/v2/')
    const controller = new AbortController()
    controller.abort()
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new TypeError('offline')))
    const options = publicSnapshotQueryOptions('https://cdn.example.test/v2/')
    await expect(options.queryFn?.({ client: new QueryClient(), queryKey: options.queryKey, signal: controller.signal, meta: undefined })).rejects.toThrow('offline')
  })

  it('prefers the in-memory copy over a stale CacheStorage copy', async () => {
    const cacheStorage = createMemoryCacheStorage()
    vi.stubGlobal('caches', cacheStorage.api)
    const bodyText = JSON.stringify(publicSnapshotFixture)
    const manifest = manifestFor(publicSnapshotFixture, bodyText)
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(jsonResponse(manifest))
      .mockResolvedValueOnce(jsonResponse(bodyText)))
    await loadPublicSnapshot('https://cdn.example.test/v2/')
    const bucket = cacheStorage.buckets.get('agriscan-public-snapshot-v2')
    bucket?.set('https://cdn.example.test/v2/', JSON.stringify({ manifest, bodyText: JSON.stringify({ ...publicSnapshotFixture, snapshot_id: 'corrupted' }) }))
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new TypeError('offline')))
    expect((await loadPublicSnapshot('https://cdn.example.test/v2/')).source).toBe('cache')
  })
})

