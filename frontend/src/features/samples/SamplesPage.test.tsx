import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import SamplesPage from './SamplesPage'

const sample = {
  sample_id: 'A+B', sub_type: 'Rice', province: 'Bangkok', region: 'Central',
  collection_date: null, status: 'completed', tested_toxin_count: 3, positive_toxin_count: 1,
}

function open(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <MemoryRouter initialEntries={[path]}><LocaleProvider><QueryClientProvider client={client}>
      <Routes>
        <Route element={<Outlet context={{ token: 'access', scope: 'own_samples', signInAgain: vi.fn() }} />}>
          <Route path="/samples" element={<SamplesPage />} />
        </Route>
      </Routes>
    </QueryClientProvider></LocaleProvider></MemoryRouter>,
  )
}

afterEach(() => vi.restoreAllMocks())

it('shows counts and moves between pages while preserving the filters and exact detail ID', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = new URL(String(input), 'http://localhost')
    return Response.json({ data: [sample], total: 28, page: Number(url.searchParams.get('page') ?? 1), page_size: 25 })
  })
  open('/samples?province=Bangkok')
  expect(screen.getByText('Loading samples…')).toBeVisible()
  await screen.findByText('Page 1 / 2')
  expect(screen.queryByRole('link', { name: 'Previous page' })).not.toBeInTheDocument()
  const table = within(screen.getByRole('table', { name: 'Samples' }))
  expect(table.getAllByRole('columnheader').map((head) => head.textContent)).toEqual([
    'Sample ID', 'Commodity', 'Province', 'Collection date', 'Status', 'Toxins tested', 'Toxins detected',
  ])
  expect(screen.getByText('Not specified')).toBeVisible()
  expect(screen.getByRole('link', { name: 'A+B' })).toHaveAttribute('href', '/samples/detail?sample_id=A%2BB&province=Bangkok')
  await userEvent.click(screen.getByRole('link', { name: 'Next page' }))
  await screen.findByText('Page 2 / 2')
  expect(screen.queryByRole('link', { name: 'Next page' })).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Previous page' })).toHaveAttribute('href', '/samples?province=Bangkok')
  expect(request).toHaveBeenLastCalledWith('/api/v1/samples?province=Bangkok&page=2', expect.any(Object))
  expect(screen.getByRole('link', { name: 'A+B' })).toHaveAttribute('href', '/samples/detail?sample_id=A%2BB&province=Bangkok&page=2')
  await userEvent.clear(screen.getByRole('textbox', { name: 'Province' }))
  await userEvent.type(screen.getByRole('textbox', { name: 'Province' }), 'Chiang Mai')
  await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }))
  await screen.findByText('Page 1 / 2')
  expect(request).toHaveBeenLastCalledWith(expect.stringContaining('province=Chiang+Mai'), expect.any(Object))
})

it.each([
  ['/samples?sort=sample_id_desc&page_size=10', 'There are no samples in your scope yet.'],
  ['/samples?status=flagged', 'No samples match these filters.'],
])('keeps filters when %s has no records', async (url, message) => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ data: [], total: 0, page: 1, page_size: 25 }))
  open(url)
  expect(await screen.findByText(message)).toBeVisible()
  expect(screen.getByRole('link', { name: 'Clear filters' })).toBeVisible()
})

it('repairs an out-of-range page with one follow-up', async () => {
  const request = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ data: [], total: 1, page: 3, page_size: 25 }))
    .mockResolvedValueOnce(Response.json({ data: [sample], total: 1, page: 1, page_size: 25 }))
  open('/samples?page=3')
  expect(await screen.findByRole('link', { name: 'A+B' })).toBeVisible()
  expect(request.mock.calls.map(([path]) => path)).toEqual(['/api/v1/samples?page=3', '/api/v1/samples'])
})

it('does not request data for invalid URLs and supports retry when an API call is unavailable', async () => {
  const request = vi.spyOn(globalThis, 'fetch')
  open('/samples?page=bad')
  expect(screen.getByRole('alert')).toHaveTextContent('Check the filters')
  expect(request).not.toHaveBeenCalled()
  request.mockResolvedValueOnce(Response.json({ code: 'SERVICE_UNAVAILABLE' }, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ data: [{ ...sample, collection_date: '2026-05-01' }], total: 1, page: 1, page_size: 25 }))
  await userEvent.click(screen.getByRole('link', { name: 'Clear filters' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Retry' }))
  expect(await screen.findByText('2026-05-01')).toBeVisible()
})

it('keeps a valid empty deep link instead of navigating or treating page as a filter', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ data: [], total: 0, page: 4, page_size: 25 }))
  open('/samples?page=4')
  expect(await screen.findByText('There are no samples in your scope yet.')).toBeVisible()
  expect(request.mock.calls.map(([url]) => url)).toEqual(['/api/v1/samples?page=4'])
})
