import { createHash } from 'node:crypto'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { LocaleContext } from '../../shared/i18n/locale'
import PublicDashboardPage from './PublicDashboardPage'
import snapshotFixture from './__fixtures__/publicSnapshot.json'
import suppressedFixture from './__fixtures__/publicSnapshotSuppressed.json'
import { clearSnapshotMemoryCache } from './snapshotApi'

const BASE = 'https://snapshot.test/v2/'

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

function page(locale: 'en' | 'th' = 'en'): ReactNode {
  if (locale === 'th') return <LocaleContext value={{ locale, setLocale: () => undefined }}><PublicDashboardPage /></LocaleContext>
  return <LocaleProvider><PublicDashboardPage /></LocaleProvider>
}

beforeEach(() => {
  clearSnapshotMemoryCache()
  vi.stubEnv('VITE_SNAPSHOT_URL', BASE)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-25T12:00:00Z'))
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('shows a loading status inside the workspace frame until the snapshot arrives', async () => {
  vi.stubGlobal('fetch', vi.fn(serve(snapshotFixture)))
  render(page())
  expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' }).closest('section')).toHaveClass('ws-page')
  expect(screen.getByRole('status', { name: '' })).toHaveTextContent('Loading the public snapshot…')
  expect(await screen.findByText('Samples reported')).toBeVisible()
})

it('renders the published snapshot in overview-then-detail order with data time, withheld cells and privacy note', async () => {
  vi.stubGlobal('fetch', vi.fn(serve(snapshotFixture)))
  render(page())
  await screen.findByText('Samples reported')
  expect(screen.getByText('Current')).toBeVisible()
  expect(screen.getByText(/Data through/)).toHaveTextContent('Data through: Nov 25, 2026, 1:30 AM')
  expect(screen.getByText(/Groups with fewer than 5 samples/)).toBeVisible()
  expect(screen.queryByText(/expired on/)).toBeNull()
  expect(screen.getByText('Samples reported').nextElementSibling).toHaveTextContent('42')
  expect(screen.getByText('Positive share', { selector: 'dt' }).nextElementSibling).toHaveTextContent('42.9%')
  const order = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
  expect(order).toEqual(['Regional detections', 'Commodities', 'Mycotoxins', 'Region by commodity', 'Co-contamination', 'Environmental conditions'])
  expect(screen.getByText('Groups withheld (fewer than 5 samples): 2')).toBeVisible()
  expect(screen.getByText('Groups withheld (fewer than 5 samples): 1')).toBeVisible()
  expect(within(screen.getByRole('row', { name: /Nan \(North\)/ })).getAllByText('Withheld').length).toBeGreaterThan(0)
  expect(screen.getByRole('row', { name: /Aflatoxin B1 \(AFB1\)/ })).toHaveTextContent('35.7%')
  expect(screen.queryByText(/Researchers can sign in/)).toBeNull()
  expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull()
})

it('offers anonymous visitors a sign-in button that opens the sign-in dialog', async () => {
  vi.stubGlobal('fetch', vi.fn(serve(snapshotFixture)))
  const onOpenSignIn = vi.fn()
  render(<LocaleProvider><PublicDashboardPage onOpenSignIn={onOpenSignIn} /></LocaleProvider>)
  await screen.findByText('Samples reported')
  expect(screen.getByText(/Researchers can sign in to see laboratory data and filters\./)).toBeVisible()
  screen.getByRole('button', { name: 'Sign in' }).click()
  expect(onOpenSignIn).toHaveBeenCalledOnce()
})

it('marks an expired snapshot as stale and says which version is shown', async () => {
  vi.setSystemTime(new Date('2026-11-27T00:00:00Z'))
  vi.stubGlobal('fetch', vi.fn(serve(snapshotFixture)))
  render(page())
  await screen.findByText('Samples reported')
  expect(screen.getByText('Stale')).toBeVisible()
  expect(screen.getByText(/expired on Nov 26, 2026, 1:00 PM/)).toBeVisible()
})

it('never shows zero for an all-withheld snapshot and says the period is unpublished', async () => {
  vi.stubGlobal('fetch', vi.fn(serve(suppressedFixture)))
  render(page())
  await screen.findByText('Samples reported')
  expect(screen.getByText(/Every group in this snapshot is withheld/)).toBeVisible()
  expect(screen.getByText(/Data period not published · Published/)).toBeVisible()
  expect(screen.getByText('Samples reported').nextElementSibling).toHaveTextContent('—')
  expect(screen.getAllByText('Some groups may be withheld; the number is not published.')).toHaveLength(2)
  expect(screen.getAllByText('No published data in this section.')).toHaveLength(5)
  expect(screen.getByText('Weather data is not included in this snapshot.')).toBeVisible()
})

it('renders Thai copy', async () => {
  vi.stubGlobal('fetch', vi.fn(serve(snapshotFixture)))
  render(page('th'))
  expect(await screen.findByText('ตัวอย่างที่รายงาน')).toBeVisible()
  expect(screen.getByText('เป็นปัจจุบัน')).toBeVisible()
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

it('shows no withheld-groups note when the snapshot says zero groups were withheld', async () => {
  const sections = { ...snapshotFixture.sections, regional: { ...snapshotFixture.sections.regional, suppressed_count: 0 } }
  vi.stubGlobal('fetch', vi.fn(serve({ ...snapshotFixture, sections })))
  render(page())
  await screen.findByText('Samples reported')
  expect(screen.queryByText('Groups withheld (fewer than 5 samples): 2')).toBeNull()
  expect(screen.getByText('Groups withheld (fewer than 5 samples): 1')).toBeVisible()
})
