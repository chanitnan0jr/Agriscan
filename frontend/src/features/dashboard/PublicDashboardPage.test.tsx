import { createHash } from 'node:crypto'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Browser } from 'leaflet'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { LocaleContext } from '../../shared/i18n/locale'
import PublicDashboardPage from './PublicDashboardPage'
import { publicCopy } from './publicCopy'
import snapshotFixture from './__fixtures__/publicSnapshot.json'
import { clearSnapshotMemoryCache } from './snapshotApi'

const BASE = 'https://snapshot.test/v2/'
const svg = Browser.svg

const emptySnapshot = {
  ...snapshotFixture,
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

function serve(snapshot: { snapshot_id: string; generated_at: string; expires_at: string; sections: unknown }) {
  const body = JSON.stringify(snapshot)
  const manifest = {
    schema_version: 2, snapshot_id: snapshot.snapshot_id, generated_at: snapshot.generated_at, expires_at: snapshot.expires_at,
    snapshot_url: `/v2/versions/${snapshot.snapshot_id}.json`, checksum_sha256: createHash('sha256').update(body).digest('hex'),
  }
  return (input: URL | string) => {
    const url = String(input)
    const text = url.endsWith('manifest.json') ? JSON.stringify(manifest) : body
    return Promise.resolve(new Response(text, { headers: { 'content-type': 'application/json' } }))
  }
}

function down(_input?: URL | string) {
  return Promise.resolve(new Response('x', { status: 503 }))
}

function localized(locale: 'en' | 'th'): ReactNode {
  return <LocaleContext value={{ locale, setLocale: () => undefined }}><PublicDashboardPage /></LocaleContext>
}

function page(locale: 'en' | 'th' = 'en'): ReactNode {
  if (locale === 'th') return localized('th')
  return <LocaleProvider><PublicDashboardPage /></LocaleProvider>
}

const cellsOf = (row: HTMLElement) => within(row).getAllByRole('cell').map((cell) => cell.textContent)

beforeEach(() => {
  clearSnapshotMemoryCache()
  Reflect.set(Browser, 'svg', true)
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  })
  vi.stubEnv('VITE_SNAPSHOT_URL', BASE)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-25T07:00:00Z'))
})

afterEach(() => {
  Reflect.set(Browser, 'svg', svg)
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('shows a loading status inside the workspace frame until the snapshot arrives', async () => {
  vi.stubGlobal('fetch', vi.fn(serve(snapshotFixture)))
  render(page())
  expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' }).closest('section')).toHaveClass('ws-page')
  const loading = screen.getByRole('status', { name: '' })
  expect(loading).toHaveTextContent('Loading the public snapshot…')
  const spinner = loading.previousElementSibling
  expect(spinner).toHaveClass('ws-spinner', 'size-5')
  expect(spinner).toHaveAttribute('aria-hidden', 'true')
  expect(spinner?.querySelector('path')).toBeInTheDocument()
  expect(await screen.findByText('Samples reported')).toBeVisible()
})

it('renders every group of the snapshot in overview-then-detail order with real numbers and the sample-count note', async () => {
  vi.stubGlobal('fetch', vi.fn(serve(snapshotFixture)))
  render(page())
  await screen.findByText('Samples reported')
  expect(screen.getByText('Current')).toBeVisible()
  expect(screen.getByText(/Data through/)).toHaveTextContent('Data through: 25/11/2026 07:00')
  expect(screen.getByText(publicCopy.en.groupNote)).toBeVisible()
  expect(screen.getByText('Published public aggregate of mycotoxin surveillance.')).toBeVisible()
  expect(screen.getByText(publicCopy.en.heatmapNote)).toBeVisible()
  expect(screen.queryByText(/expired on/)).toBeNull()
  expect(screen.getByText('Samples reported').nextElementSibling).toHaveTextContent('9')
  expect(screen.getByText('Positive share', { selector: 'dt' }).nextElementSibling).toHaveTextContent('44.4%')
  const order = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
  expect(order).toEqual(['Regional detections', 'Commodities', 'Mycotoxins', 'Region by commodity', 'Co-contamination', 'Environmental conditions'])
  expect(screen.getByRole('row', { name: /Aflatoxin B1 \(AFB1\)/ })).toHaveTextContent('33.3%')
  expect(screen.queryByText(/Sign in with a laboratory account/)).toBeNull()
  expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull()
  expect(screen.getByText('Current')).toHaveAttribute('data-tone', 'completed')
  expect(screen.queryByText(/verified copy saved earlier/)).toBeNull()
  expect(screen.getByText('Positive samples', { selector: 'dt' }).nextElementSibling).toHaveTextContent('4')
  expect(screen.getByText('Provinces covered', { selector: 'dt' }).nextElementSibling).toHaveTextContent('4')
  expect(screen.getByText('Toxins detected', { selector: 'dt' }).nextElementSibling).toHaveTextContent('2')
  const regionsTable = screen.getByRole('table', { name: 'Regions' })
  expect(within(regionsTable).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Region', 'Samples', 'Positive', 'Positive share'])
  expect(within(regionsTable).getByRole('row', { name: /Central/ })).toHaveTextContent('4')
  const provincesTable = screen.getByRole('table', { name: 'Provinces' })
  expect(within(provincesTable).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Province', 'Dominant toxin', 'Samples', 'Positive', 'Positive share'])
  const commoditiesTable = screen.getByRole('table', { name: 'Commodities' })
  expect(within(commoditiesTable).getByRole('columnheader', { name: 'Commodity' })).toBeVisible()
  expect(within(commoditiesTable).getByRole('row', { name: /Maize/ })).toHaveTextContent('5')
  expect(within(screen.getByRole('table', { name: 'Mycotoxins' })).getByRole('columnheader', { name: 'Toxin' })).toBeVisible()
  expect(screen.getByRole('table', { name: 'Region by commodity' })).toBeVisible()
  expect(screen.getByText('Average toxins per sample')).toBeVisible()
  expect(screen.getByText('Most common pair').nextElementSibling).toHaveTextContent('None detected')
  expect(screen.getByText('Location: Bangkok')).toBeVisible()
  expect(screen.getByText('Soil temperature (°C)', { selector: 'dt' }).nextElementSibling).toHaveTextContent('—No data')
  const map = screen.getByRole('region', { name: 'Thailand detection map' })
  expect(screen.getByText('Samples reported').compareDocumentPosition(map)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  expect(map.compareDocumentPosition(regionsTable)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  expect(regionsTable.compareDocumentPosition(provincesTable)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  expect(map.compareDocumentPosition(provincesTable)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
})

it('shows small groups, groups without positives and missing numbers as they are', async () => {
  vi.stubGlobal('fetch', vi.fn(serve(snapshotFixture)))
  render(page())
  await screen.findByText('Samples reported')
  const provincesTable = screen.getByRole('table', { name: 'Provinces' })
  const commoditiesTable = screen.getByRole('table', { name: 'Commodities' })

  // The tables show groups of 1, 2 and 4 samples with their numbers.
  expect(cellsOf(within(provincesTable).getByRole('row', { name: /Nan \(North\)/ }))).toEqual(['AFB1', '1', '1', '100%'])
  expect(cellsOf(within(provincesTable).getByRole('row', { name: /Chiang Mai \(North\)/ }))).toEqual(['DON', '2', '1', '50%'])
  expect(cellsOf(within(provincesTable).getByRole('row', { name: /Bangkok \(Central\)/ }))).toEqual(['AFB1', '4', '2', '50%'])

  // A province without a region shows its name with no brackets and None as on the internal dashboard.
  expect(within(provincesTable).getByText('Phrae', { selector: 'th[scope="row"]' })).toBeVisible()
  expect(within(provincesTable).getByRole('row', { name: /^Phrae/ })).toBeVisible()
  expect(cellsOf(within(provincesTable).getByRole('row', { name: /^Phrae/ }))).toEqual(['None detected', '2', '0', '0%'])
  expect(screen.queryByText(/Phrae \(/)).toBeNull()

  // Sample types without positives show 0 counts and 0%.
  expect(cellsOf(within(commoditiesTable).getByRole('row', { name: /Sorghum/ }))).toEqual(['2', '0', '0%'])
  expect(cellsOf(within(commoditiesTable).getByRole('row', { name: /Cassava/ }))).toEqual(['1', '0', '0%'])
  expect(cellsOf(within(screen.getByRole('table', { name: 'Mycotoxins' })).getByRole('row', { name: /Ochratoxin A \(OTA\)/ }))).toEqual(['3', '0', '0%'])

  // Heatmap: present cells show their share (including 0%), combinations without samples show —.
  const heatmapTable = screen.getByRole('table', { name: 'Region by commodity' })
  expect(cellsOf(within(heatmapTable).getByRole('row', { name: /Central/ }))).toEqual(['0% n=1', '—No data', '66.7% n=3'])
  expect(cellsOf(within(heatmapTable).getByRole('row', { name: /North/ }))).toEqual(['—No data', '0% n=1', '100% n=2'])
  expect(screen.getAllByText('No data', { selector: '.sr-only' })).toHaveLength(4)
  expect(screen.queryByText(/withheld|suppress|hidden|ปกปิด/i)).toBeNull()
})

it('offers anonymous visitors a sign-in button that opens the sign-in dialog', async () => {
  vi.stubGlobal('fetch', vi.fn(serve(snapshotFixture)))
  const onOpenSignIn = vi.fn()
  render(<LocaleProvider><PublicDashboardPage onOpenSignIn={onOpenSignIn} /></LocaleProvider>)
  await screen.findByText('Samples reported')
  expect(screen.getByText(/Sign in with a laboratory account to see laboratory data and filters\./)).toBeVisible()
  screen.getByRole('button', { name: 'Sign in' }).click()
  expect(onOpenSignIn).toHaveBeenCalledOnce()
})

it('keeps the map description and reveals the province figures beyond the first ten', async () => {
  const provinces = Array.from({ length: 11 }, (_, index) => ({
    province: `Province ${index + 1}`, region: 'Central', sample_count: 100,
    positive_count: index, positive_pct: index, dominant_toxin: 'AFB1', dominant_commodity: 'Rice',
  }))
  const sections = snapshotFixture.sections
  vi.stubGlobal('fetch', vi.fn(serve({ ...snapshotFixture, sections: { ...sections, regional: { ...sections.regional, provinces } } })))
  const user = userEvent.setup()
  render(page())
  const table = await screen.findByRole('table', { name: 'Provinces' })
  const map = screen.getByRole('region', { name: 'Thailand detection map' })
  expect(map).toHaveAccessibleDescription('The provinces table below has the same numbers.')
  expect(within(table).getAllByRole('rowheader').map((cell) => cell.firstChild?.textContent)).toEqual(
    provinces.slice(1).toReversed().map((row) => `${row.province} (Central)`),
  )
  await user.click(screen.getByRole('button', { name: 'Show all 11 · Provinces' }))
  expect(cellsOf(within(table).getByRole('row', { name: /^Province 1 \(Central\)/ }))).toEqual(['AFB1', '100', '0', '0%'])
  expect(map).toHaveAccessibleDescription('The provinces table below has the same numbers.')
})

it('marks an expired snapshot as stale and says which version is shown', async () => {
  vi.setSystemTime(new Date('2026-11-25T12:00:00Z'))
  vi.stubGlobal('fetch', vi.fn(serve(snapshotFixture)))
  render(page())
  await screen.findByText('Samples reported')
  expect(screen.getByText('Stale')).toHaveAttribute('data-tone', 'in_progress')
  expect(screen.getByText(/expired on 25\/11\/2026 15:00/)).toBeVisible()
})

it.each(['en', 'th'] as const)('shows zeros and no published data for a sample-free %s snapshot, without a warning', async (locale) => {
  vi.stubGlobal('fetch', vi.fn(serve(emptySnapshot)))
  render(localized(locale))
  const t = publicCopy[locale]
  expect(await screen.findByText(t.totalSamples)).toBeVisible()
  expect(screen.getByText(t.totalSamples).nextElementSibling).toHaveTextContent('0')
  expect(screen.getByText(t.positiveSamples, { selector: 'dt' }).nextElementSibling).toHaveTextContent('0')
  expect(screen.getByText(t.positivePct, { selector: 'dt' }).nextElementSibling).toHaveTextContent('0%')
  expect(screen.getByText(t.provincesCovered, { selector: 'dt' }).nextElementSibling).toHaveTextContent('0')
  expect(screen.getByText(t.toxinsDetected, { selector: 'dt' }).nextElementSibling).toHaveTextContent('0')
  expect(screen.getByText(`${t.periodNotPublished} · ${t.generatedAt}`, { exact: false })).toHaveTextContent(`${t.periodNotPublished} · ${t.generatedAt}: 25/11/2026 13:00`)
  expect(screen.getAllByText(t.noData)).toHaveLength(5)
  expect(screen.queryByRole('button', { name: /zoom in|ขยายแผนที่/i })).toBeNull()
  expect(screen.getByText(t.weatherUnavailable)).toBeVisible()
  expect(screen.queryByText(/withheld|suppress|hidden|ปกปิด/i)).toBeNull()
  expect(screen.queryByText(/expired on|หมดอายุเมื่อ/)).toBeNull()
})

it('lists the provinces when no sample names a region', async () => {
  const provinces = [{ province: 'Phrae', region: '', sample_count: 2, positive_count: 0, positive_pct: 0, dominant_toxin: 'None', dominant_commodity: 'Rice' }]
  vi.stubGlobal('fetch', vi.fn(serve({ ...emptySnapshot, sections: { ...emptySnapshot.sections, kpis: { ...emptySnapshot.sections.kpis, total_samples: 2 }, regional: { provinces, regions: [], suppressed_count: 0 } } })))
  render(page())
  expect(cellsOf(within(await screen.findByRole('table', { name: 'Provinces' })).getByRole('row', { name: /^Phrae/ }))).toEqual(['None detected', '2', '0', '0%'])
})

it('renders Thai copy for the group of 1 sample, the province without region, None and missing values', async () => {
  vi.stubGlobal('fetch', vi.fn(serve(snapshotFixture)))
  render(page('th'))
  expect(await screen.findByText('ตัวอย่างที่รายงาน')).toBeVisible()
  expect(screen.getByText('เป็นปัจจุบัน')).toBeVisible()
  expect(screen.getByText(publicCopy.th.groupNote)).toBeVisible()
  expect(screen.getByText(publicCopy.th.description)).toBeVisible()
  const provincesTable = screen.getByRole('table', { name: 'จังหวัด' })
  expect(cellsOf(within(provincesTable).getByRole('row', { name: /Nan \(North\)/ }))).toEqual(['AFB1', '1', '1', '100%'])
  expect(within(provincesTable).getByText('Phrae', { selector: 'th[scope="row"]' })).toBeVisible()
  expect(cellsOf(within(provincesTable).getByRole('row', { name: /^Phrae/ }))).toEqual(['ไม่พบสาร', '2', '0', '0%'])
  expect(screen.getByText('คู่ที่พบบ่อยที่สุด').nextElementSibling).toHaveTextContent('ไม่พบสาร')
  expect(screen.getAllByText('ไม่มีข้อมูล', { selector: '.sr-only' })).toHaveLength(4)
  expect(screen.queryByText(/withheld|suppress|hidden|ปกปิด/i)).toBeNull()
})

it('switches languages in place without loading the file again', async () => {
  const fetchMock = vi.fn(serve(snapshotFixture))
  vi.stubGlobal('fetch', fetchMock)
  const view = render(localized('en'))
  expect(await screen.findByText('Samples reported')).toBeVisible()
  expect(screen.getByText('Most common pair').nextElementSibling).toHaveTextContent('None detected')

  view.rerender(localized('th'))
  expect(screen.getByText(publicCopy.th.groupNote)).toBeVisible()
  expect(screen.getByText('คู่ที่พบบ่อยที่สุด').nextElementSibling).toHaveTextContent('ไม่พบสาร')
  expect(screen.queryByText('None detected')).toBeNull()

  view.rerender(localized('en'))
  expect(screen.getByText(publicCopy.en.groupNote)).toBeVisible()
  expect(screen.queryByText('คู่ที่พบบ่อยที่สุด')).toBeNull()
  expect(screen.getByText('Most common pair').nextElementSibling).toHaveTextContent('None detected')
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

it('shows an alert with retry when the snapshot is unreachable and no verified copy exists', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const fetchMock = vi.fn<(input: URL | string) => Promise<Response>>(down)
  vi.stubGlobal('fetch', fetchMock)
  render(page())
  expect(await screen.findByRole('alert')).toHaveTextContent('The public snapshot could not be loaded.')
  fetchMock.mockImplementation(serve(snapshotFixture))
  await user.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('Samples reported')).toBeVisible()
  expect(screen.queryByRole('alert')).toBeNull()
})

it('falls back to the verified cached copy and says so', async () => {
  const fetchMock = vi.fn<(input: URL | string) => Promise<Response>>(serve(snapshotFixture))
  vi.stubGlobal('fetch', fetchMock)
  const first = render(page())
  await screen.findByText('Samples reported')
  first.unmount()
  fetchMock.mockImplementation(down)
  render(page())
  expect(await screen.findByText(/verified copy saved earlier/)).toBeVisible()
  expect(screen.getByText('Samples reported')).toBeVisible()
})

it('reports a missing snapshot URL without calling the network', () => {
  vi.stubEnv('VITE_SNAPSHOT_URL', '')
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  render(page())
  expect(screen.getByRole('alert')).toHaveTextContent('not configured')
  expect(fetchMock).not.toHaveBeenCalled()
})

describe('snapshot expiry while the page is open', () => {
  const snapshot = { ...emptySnapshot, expires_at: '2026-11-25T07:00:05Z' }
  const expiresAt = Date.parse(snapshot.expires_at)

  const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
  const visibilityChanged = () => act(() => { window.dispatchEvent(new Event('visibilitychange')) })

  async function afterUpdate(assertion: () => void) {
    await vi.waitFor(async () => {
      await advance(1)
      assertion()
    }, { interval: 10, timeout: 700 })
  }

  async function open(initial = snapshot) {
    const fetchMock = vi.fn(serve(initial))
    vi.stubGlobal('fetch', fetchMock)
    render(page())
    await afterUpdate(() => expect(screen.getByText('Current')).toBeVisible())
    return fetchMock
  }

  beforeEach(() => {
    vi.useRealTimers()
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    vi.setSystemTime(new Date('2026-11-25T07:00:00Z'))
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('replaces an expired file with a newer one while keeping the dashboard mounted', async () => {
    const fetchMock = await open()
    const summary = screen.getByText('Samples reported')
    const serveNew = serve({
      ...snapshot,
      snapshot_id: '20261125-070005Z-next001',
      generated_at: '2026-11-25T07:00:05Z',
      expires_at: '2026-11-25T08:00:05Z',
    })
    let sendManifest: ((response: Response) => void) | undefined
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => { sendManifest = resolve }))
      .mockImplementation(serveNew)

    await advance(expiresAt - Date.now())
    expect(screen.getByText('Current')).toBeVisible()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    await advance(2)
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(screen.getByText('Stale')).toBeVisible()
    expect(screen.getByText('Samples reported')).toBe(summary)
    expect(screen.queryByText(publicCopy.en.loading)).toBeNull()

    sendManifest?.(await serveNew(`${BASE}manifest.json`))
    await afterUpdate(() => expect(screen.getByText('Current')).toBeVisible())
    expect(screen.getByText(/Data period not published/)).toHaveTextContent('25/11/2026 14:00')
    expect(screen.getByText('Samples reported')).toBe(summary)
    expect(screen.queryByText(/expired on/)).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it.each(['same file', 'offline', 'HTTP error'] as const)('keeps the expired data visible after refresh (%s)', async (outcome) => {
    const fetchMock = await open()
    const summary = screen.getByText('Samples reported')
    if (outcome === 'offline') fetchMock.mockRejectedValue(new TypeError('offline'))
    if (outcome === 'HTTP error') fetchMock.mockResolvedValue(new Response(null, { status: 404 }))

    await advance(expiresAt - Date.now() + 2)
    await afterUpdate(() => {
      if (outcome === 'offline') expect(screen.getByText(publicCopy.en.cachedNote)).toBeVisible()
      expect(screen.getByText('Stale')).toHaveAttribute('data-tone', 'in_progress')
    })
    expect(screen.getByText(/expired on 25\/11\/2026 14:00/)).toBeVisible()
    expect(screen.getByText('Samples reported')).toBe(summary)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByText(publicCopy.en.loading)).toBeNull()
    const calls = outcome === 'same file' ? 4 : 3
    expect(fetchMock).toHaveBeenCalledTimes(calls)
    await advance(60_000)
    expect(fetchMock).toHaveBeenCalledTimes(calls)
    await advance(4 * 60_000)
    expect(fetchMock).toHaveBeenCalledTimes(calls + (outcome === 'same file' ? 2 : 1))
  })

  it.each(['elapsed time', 'clock jump'])('catches up on return from a hidden tab (%s)', async (timeChange) => {
    const fetchMock = await open()
    await visibilityChanged()
    expect(fetchMock).toHaveBeenCalledTimes(2)

    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await visibilityChanged()
    const interval = vi.spyOn(globalThis, 'setInterval')
    if (timeChange === 'elapsed time') await advance(12_000)
    else vi.setSystemTime(expiresAt + 1)
    await act(() => {
      window.dispatchEvent(new Event('offline'))
      window.dispatchEvent(new Event('online'))
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(interval.mock.calls.every(([, delay]) => delay !== undefined && delay >= 1_000)).toBe(true)

    let sendManifest: ((response: Response) => void) | undefined
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => { sendManifest = resolve }))
    visibility.mockReturnValue('visible')
    await visibilityChanged()
    await advance(0)
    expect(screen.getByText('Stale')).toBeVisible()
    expect(screen.getByText(/expired on/)).toBeVisible()
    expect(fetchMock).toHaveBeenCalledTimes(3)

    sendManifest?.(await serve(snapshot)(`${BASE}manifest.json`))
    await afterUpdate(() => expect(fetchMock).toHaveBeenCalledTimes(4))
    await visibilityChanged()
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it('catches up in a tab that was hidden past the browser timer limit', async () => {
    const far = { ...snapshot, expires_at: '2026-12-26T07:00:00Z' }
    const fetchMock = await open(far)
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await visibilityChanged()
    vi.setSystemTime(Date.parse(far.expires_at) + 1)
    visibility.mockReturnValue('visible')
    await visibilityChanged()
    await afterUpdate(() => expect(screen.getByText('Stale')).toBeVisible())
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it.each(['hidden tab', 'HTTP error'] as const)('says that a long-lived file ran out after its early refresh was missed (%s)', async (cause) => {
    const far = { ...snapshot, expires_at: '2026-12-26T07:00:00Z' }
    const fetchMock = await open(far)
    const visibility = vi.spyOn(document, 'visibilityState', 'get')
    if (cause === 'hidden tab') {
      visibility.mockReturnValue('hidden')
      await visibilityChanged()
    } else fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }))
    await advance(2_147_483_646)
    await advance(1_000)
    if (cause === 'hidden tab') expect(fetchMock).toHaveBeenCalledTimes(2)
    visibility.mockReturnValue('visible')
    await visibilityChanged()
    await advance(1_000)
    expect(screen.getByText('Current')).toBeVisible()
    expect(screen.queryByText(/expired on/)).toBeNull()

    await advance(Date.parse(far.expires_at) - Date.now() + 2)
    await afterUpdate(() => expect(screen.getByText('Stale')).toBeVisible())
  })

  it('retries an initial load failure when the tab returns to view', async () => {
    const fetchMock = vi.fn<(input: URL | string) => Promise<Response>>(down)
    vi.stubGlobal('fetch', fetchMock)
    render(page())
    await afterUpdate(() => expect(screen.getByRole('alert')).toHaveTextContent(publicCopy.en.error))
    await advance(2_000)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    fetchMock.mockImplementation(serve(snapshot))
    await visibilityChanged()
    await afterUpdate(() => expect(screen.getByText('Current')).toBeVisible())
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('retries an initial load failure when the connection returns', async () => {
    const fetchMock = vi.fn<(input: URL | string) => Promise<Response>>(down)
    vi.stubGlobal('fetch', fetchMock)
    render(page())
    await afterUpdate(() => expect(screen.getByRole('alert')).toHaveTextContent(publicCopy.en.error))

    fetchMock.mockImplementation(serve(snapshot))
    await act(() => {
      window.dispatchEvent(new Event('offline'))
      window.dispatchEvent(new Event('online'))
    })
    await afterUpdate(() => expect(screen.getByText('Current')).toBeVisible())
  })

  it('keeps the retry interval when the connection flickers with an expired file', async () => {
    const fetchMock = vi.fn(serve(snapshot))
    vi.stubGlobal('fetch', fetchMock)
    vi.setSystemTime(expiresAt + 60_000)
    render(page())
    await afterUpdate(() => expect(screen.getByText('Stale')).toBeVisible())

    await act(() => {
      window.dispatchEvent(new Event('offline'))
      window.dispatchEvent(new Event('online'))
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('handles expiry beyond the browser timer limit without rapid requests', async () => {
    const far = { ...snapshot, expires_at: '2026-12-26T07:00:00Z' }
    const interval = vi.spyOn(globalThis, 'setInterval')
    const timeout = vi.spyOn(globalThis, 'setTimeout')
    const fetchMock = await open(far)
    await advance(2_000)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(screen.getByText('Current')).toBeVisible()
    expect([...interval.mock.calls, ...timeout.mock.calls].every(([, delay]) =>
      delay === undefined || delay <= 2_147_483_647)).toBe(true)

    await advance(Date.parse(far.expires_at) - Date.now())
    expect(screen.getByText('Current')).toBeVisible()
    const calls = fetchMock.mock.calls.length
    await advance(2)
    await afterUpdate(() => expect(screen.getByText('Stale')).toBeVisible())
    await advance(1_000)
    expect(fetchMock).toHaveBeenCalledTimes(calls + 2)
  })
})
