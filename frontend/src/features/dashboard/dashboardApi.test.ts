import { afterEach, expect, it, vi } from 'vitest'
import fixture from './__fixtures__/response.json'
import { getDashboard, getWeather } from './dashboardApi'

afterEach(() => vi.restoreAllMocks())

it('passes a scoped Bearer request and the canonical applied filter to the v2 API', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(fixture))
  const controller = new AbortController()
  expect(await getDashboard('province=Chiang+Mai', 'own_samples', 'lab-token', controller.signal)).toEqual(fixture.sections)
  expect(request).toHaveBeenCalledExactlyOnceWith('/api/v1/dashboard?province=Chiang+Mai', expect.objectContaining({
    method: 'GET', credentials: 'same-origin', headers: { Authorization: 'Bearer lab-token' },
  }))
  const signal = request.mock.calls[0]?.[1]?.signal
  controller.abort()
  expect(signal?.aborted).toBe(true)
})

it('rejects a scope mismatch, a v1 response and non-numeric counts', async () => {
  const signal = new AbortController().signal
  const request = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json(fixture))
    .mockResolvedValueOnce(Response.json({ ...fixture, schema_version: 1 }))
    .mockResolvedValueOnce(Response.json({ ...fixture, sections: { ...fixture.sections, kpis: { total_samples: '4' } } }))
  await expect(getDashboard('', 'lab_all_samples', 'token', signal)).rejects.toThrow('Dashboard response scope mismatch')
  await expect(getDashboard('', 'own_samples', 'token', signal)).rejects.toThrow()
  await expect(getDashboard('', 'own_samples', 'token', signal)).rejects.toThrow()
  expect(request.mock.calls.map(([path]) => path)).toEqual(['/api/v1/dashboard', '/api/v1/dashboard', '/api/v1/dashboard'])
})

it.each([
  { total_samples: -1 }, { total_samples: 0.5 }, { positive_pct: -1 }, { positive_pct: 101 },
])('rejects out-of-range aggregate metrics %j', async (override) => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
    ...fixture, sections: { ...fixture.sections, kpis: { ...fixture.sections.kpis, ...override } },
  }))
  await expect(getDashboard('', 'own_samples', 'token', new AbortController().signal)).rejects.toThrow()
})

it('loads weather separately and validates its status and data', async () => {
  const signal = new AbortController().signal
  const request = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ status: 'unavailable', data: null }))
    .mockResolvedValueOnce(Response.json({ status: 'fresh', data: null }))
    .mockResolvedValueOnce(Response.json({ code: 'SERVICE_UNAVAILABLE' }, { status: 503 }))
  expect(await getWeather('sub_type=Rice', 'weather-token', signal)).toEqual({ status: 'unavailable', data: null })
  await expect(getWeather('', 'weather-token', signal)).rejects.toThrow()
  await expect(getWeather('', 'weather-token', signal)).rejects.toMatchObject({ status: 503 })
  expect(request).toHaveBeenNthCalledWith(1, '/api/v1/dashboard/weather?sub_type=Rice', expect.objectContaining({
    headers: { Authorization: 'Bearer weather-token' },
  }))
  expect(request).toHaveBeenLastCalledWith('/api/v1/dashboard/weather', expect.any(Object))
})

it.each(['fresh', 'stale'])('preserves the %s NASA series and passes query cancellation to the transport', async (status) => {
  const point = { temperature_c: 30.25, relative_humidity_pct: 82.8, precipitation_mm_hour: 0, soil_temperature_c: null }
  const result = {
    status, data: {
      location: { label: 'Bangkok' }, summary: { ...point, precipitation_total_mm: 0 },
      points: [{ ...point, date: '2026-05-02' }],
    },
  }
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(result))
  const controller = new AbortController()
  expect(await getWeather('province=Bangkok', 'lab-token', controller.signal)).toEqual(result)
  expect(request).toHaveBeenCalledWith('/api/v1/dashboard/weather?province=Bangkok', expect.any(Object))
  const signal = request.mock.calls[0]?.[1]?.signal
  controller.abort()
  expect(signal?.aborted).toBe(true)
})

it('parses the optional weather window and rejects a malformed one', async () => {
  const point = { temperature_c: 30.25, relative_humidity_pct: 82.8, precipitation_mm_hour: 0, soil_temperature_c: null }
  const body = (window: unknown) => ({
    status: 'fresh', data: { location: { label: 'Bangkok' }, summary: { ...point, precipitation_total_mm: 0 }, points: [], window },
  })
  const window = { start: '2026-04-02', end: '2026-05-01', max_days: 30, capped: true }
  const request = vi.spyOn(globalThis, 'fetch')
  request.mockResolvedValueOnce(Response.json(body(window)))
  expect(await getWeather('', 't', new AbortController().signal)).toEqual(body(window))
  request.mockResolvedValueOnce(Response.json(body(undefined)))
  expect(await getWeather('', 't', new AbortController().signal)).not.toHaveProperty('data.window')
  request.mockResolvedValueOnce(Response.json(body({ ...window, max_days: 0 })))
  await expect(getWeather('', 't', new AbortController().signal)).rejects.toThrow()
})

it('accepts a null dominant toxin on provinces', async () => {
  const provinces = fixture.sections.regional.provinces.map((row) => ({ ...row, dominant_toxin: null }))
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ ...fixture, sections: { ...fixture.sections, regional: { ...fixture.sections.regional, provinces } } }))
  const sections = await getDashboard('', 'own_samples', 't', new AbortController().signal)
  expect(sections.regional.provinces.map((row) => row.dominant_toxin)).toEqual([null, null])
})
