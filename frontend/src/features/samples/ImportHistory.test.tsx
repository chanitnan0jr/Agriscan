import { QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ApiError } from '../../shared/api/client'
import { createQueryClient } from '../../shared/api/queryClient'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { listImportJobs, type ImportJob } from './importApi'
import { ImportHistory } from './ImportHistory'

vi.mock('./importApi', async (importOriginal) => ({
  ...await importOriginal<typeof import('./importApi')>(),
  listImportJobs: vi.fn(),
}))

const job: ImportJob = {
  id: 12, user_name: 'Ann', filename: 'new.csv', mode: 'create', status: 'completed', error_code: null, total_rows: 40, processed_rows: 40,
  created_count: 5, overwritten_count: 6, updated_count: 0, skipped_count: 9, unmatched_count: 1, failed_count: 2, created_at: '2026-12-25T08:00:00Z',
}
const update: ImportJob = { ...job, id: 11, filename: 'results.xlsx', mode: 'update', created_count: 0, overwritten_count: 0, updated_count: 7, unmatched_count: 0, failed_count: 0 }
const mockList = vi.mocked(listImportJobs)
const onOpen = vi.fn()
const signInAgain = vi.fn()

let client: ReturnType<typeof createQueryClient>

function renderHistory({ showPerson = true } = {}) {
  client = createQueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } })
  render(
    <QueryClientProvider client={client}><LocaleProvider>
      <ImportHistory token="test-token" showPerson={showPerson} onOpen={onOpen} signInAgain={signInAgain} />
    </LocaleProvider></QueryClientProvider>,
  )
  return userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
}

const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const row = (file: string, id: string) => screen.getByRole('row', { name: new RegExp(`^${file.replace('.', '\\.')} ?No\\. ${id}\\b`) })
const cells = (file: string, id: string) => within(row(file, id)).getAllByRole('cell').map(cell => cell.textContent)
const about = (file: string, id: string) => within(row(file, id)).getByRole('rowheader').textContent
const historyTable = () => screen.getByRole('table', { name: 'Recent imports' }).parentElement

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }))
afterEach(() => {
  vi.useRealTimers()
  vi.resetAllMocks()
})

it('lists who imported which file with what result, and opens one', async () => {
  mockList.mockResolvedValue({ items: [job, update, { ...update, id: 10, user_name: null, status: 'failed' }], next_before: null })
  const user = renderHistory()
  expect(screen.getByText('Loading recent imports…')).toBeVisible()
  await pass(0)
  expect(mockList).toHaveBeenCalledExactlyOnceWith(null, 'test-token', expect.any(AbortSignal))
  expect(screen.getByRole('heading', { name: 'Recent imports', level: 3 })).toHaveFocus()
  expect(about('new.csv', '12')).toBe('new.csvNo. 12 · Register new samples · Ann')
  expect(cells('new.csv', '12')).toEqual(['Finished', '11', '3', '25/12/2026 15:00', 'View'])
  expect(about('results.xlsx', '11')).toBe('results.xlsxNo. 11 · Update lab results · Ann')
  expect(cells('results.xlsx', '11')).toEqual(['Finished', '7', '0', '25/12/2026 15:00', 'View'])
  expect(about('results.xlsx', '10')).toBe('results.xlsxNo. 10 · Update lab results')
  expect(cells('results.xlsx', '10').slice(0, 3)).toEqual(['Stopped', '7', '0'])
  expect(screen.getAllByRole('columnheader').map(head => head.textContent)).toEqual(['File', 'Status', 'Saved', 'Need attention', 'Started', 'View'])
  expect(screen.queryByRole('button', { name: 'Next' })).toBeNull()
  expect(screen.queryByText('No files have been imported yet.')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'View results.xlsx (11)' }))
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(update)
  await pass(20_000)
  expect(mockList).toHaveBeenCalledOnce()
})

it('leaves the person out for an account that only sees its own imports', async () => {
  mockList.mockResolvedValue({ items: [job], next_before: null })
  renderHistory({ showPerson: false })
  await pass(0)
  expect(about('new.csv', '12')).toBe('new.csvNo. 12 · Register new samples')
  expect(screen.getByRole('button', { name: 'View new.csv (12)' })).toBeEnabled()
})

it('refreshes while any import is running', async () => {
  mockList.mockResolvedValueOnce({ items: [{ ...job, id: 13, status: 'processing', processed_rows: 30 }, job], next_before: null })
    .mockResolvedValueOnce({ items: [{ ...job, id: 13, status: 'queued', processed_rows: 0 }, job], next_before: null })
    .mockResolvedValue({ items: [{ ...job, id: 13 }, job], next_before: null })
  renderHistory()
  await pass(0)
  expect(cells('new.csv', '13')[0]).toBe('Saving 30 / 40')
  await pass(2100)
  expect(cells('new.csv', '13')[0]).toBe('Waiting')
  await pass(2100)
  expect(cells('new.csv', '13')[0]).toBe('Finished')
  await pass(20_000)
  expect(mockList).toHaveBeenCalledTimes(3)
})

it('pages back in time and forward again', async () => {
  mockList.mockImplementation(async (before) => before === null ? { items: [job], next_before: 12 } : { items: [update], next_before: null })
  const user = renderHistory()
  await pass(0)
  expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Next' }))
  await pass(0)
  expect(mockList).toHaveBeenLastCalledWith(12, 'test-token', expect.any(AbortSignal))
  expect(screen.getByText('results.xlsx')).toBeVisible()
  expect(screen.queryByText('new.csv')).toBeNull()
  expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Previous' }))
  expect(screen.getByText('new.csv')).toBeVisible()
})

function holdOlderPage() {
  let arrive: (page: { items: ImportJob[]; next_before: number | null }) => void = () => undefined
  mockList.mockImplementation((before) => before === null
    ? Promise.resolve({ items: [job], next_before: 12 })
    : new Promise(resolve => { arrive = resolve }))
  return (page: { items: ImportJob[]; next_before: number | null }) => arrive(page)
}

it('counts a second Next while the older page is still loading as the same press', async () => {
  const arrive = holdOlderPage()
  const user = renderHistory()
  await pass(0)
  await user.click(screen.getByRole('button', { name: 'Next' }))
  await user.click(screen.getByRole('button', { name: 'Next' }))
  await act(async () => { arrive({ items: [update], next_before: null }) })
  await pass(0)
  expect(screen.getByText('results.xlsx')).toBeVisible()
  expect(screen.queryByText('new.csv')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Previous' }))
  expect(screen.getByText('new.csv')).toBeVisible()
  expect(screen.queryByText('results.xlsx')).toBeNull()
})

it('goes back to the newest page when Previous is pressed before the older page arrives', async () => {
  const arrive = holdOlderPage()
  const user = renderHistory()
  await pass(0)
  await user.click(screen.getByRole('button', { name: 'Next' }))
  await user.click(screen.getByRole('button', { name: 'Previous' }))
  expect(screen.getByText('new.csv')).toBeVisible()
  expect(historyTable()).toHaveAttribute('aria-busy', 'false')
  await user.click(screen.getByRole('button', { name: 'Next' }))
  await act(async () => { arrive({ items: [update], next_before: null }) })
  await pass(0)
  expect(screen.getByText('results.xlsx')).toBeVisible()
  expect(screen.queryByText('new.csv')).toBeNull()
})

it('keeps the focus on Next while the older page loads', async () => {
  holdOlderPage()
  const user = renderHistory()
  await pass(0)
  const next = screen.getByRole('button', { name: 'Next' })
  next.focus()
  await user.keyboard('{Enter}')
  expect(screen.getByRole('button', { name: 'Next' })).toHaveFocus()
  expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled()
})

it('says the table is busy while the older page loads and not afterwards', async () => {
  const arrive = holdOlderPage()
  const user = renderHistory()
  await pass(0)
  expect(historyTable()).toHaveAttribute('aria-busy', 'false')
  expect(screen.queryByText('Loading recent imports…')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Next' }))
  expect(historyTable()).toHaveAttribute('aria-busy', 'true')
  expect(screen.getByText('Loading recent imports…')).toBeVisible()
  expect(screen.getByText('new.csv')).toBeVisible()
  await act(async () => { arrive({ items: [update], next_before: null }) })
  await pass(0)
  expect(historyTable()).toHaveAttribute('aria-busy', 'false')
  expect(screen.queryByText('Loading recent imports…')).toBeNull()
  expect(screen.getByText('results.xlsx')).toBeVisible()
})

it('still pages while the same page is refreshing', async () => {
  let arrive: (page: { items: ImportJob[]; next_before: number | null }) => void = () => undefined
  mockList.mockResolvedValueOnce({ items: [{ ...job, status: 'processing', processed_rows: 30 }], next_before: 12 })
    .mockImplementationOnce(() => new Promise(resolve => { arrive = resolve }))
    .mockResolvedValueOnce({ items: [update], next_before: null })
  const user = renderHistory()
  await pass(0)
  await pass(2100)
  expect(mockList).toHaveBeenCalledTimes(2)
  expect(historyTable()).toHaveAttribute('aria-busy', 'false')
  await user.click(screen.getByRole('button', { name: 'Next' }))
  await pass(0)
  expect(screen.getByText('results.xlsx')).toBeVisible()
  await act(async () => { arrive({ items: [{ ...job, status: 'completed' }], next_before: 12 }) })
})

it('goes back one page at a time', async () => {
  const pages = new Map<number | null, { items: ImportJob[]; next_before: number | null }>([
    [null, { items: [job], next_before: 12 }],
    [12, { items: [update], next_before: 11 }],
    [11, { items: [{ ...update, id: 11, filename: 'oldest.csv' }], next_before: null }],
  ])
  mockList.mockImplementation(async (before) => pages.get(before) ?? { items: [], next_before: null })
  const user = renderHistory()
  await pass(0)
  await user.click(screen.getByRole('button', { name: 'Next' }))
  await pass(0)
  await user.click(screen.getByRole('button', { name: 'Next' }))
  await pass(0)
  expect(screen.getByText('oldest.csv')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Previous' }))
  expect(screen.getByText('results.xlsx')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Previous' }))
  expect(screen.getByText('new.csv')).toBeVisible()
})

it('keeps the paging row while a newest page that left the cache loads again', async () => {
  const arrive = holdOlderPage()
  const user = renderHistory()
  await pass(0)
  await user.click(screen.getByRole('button', { name: 'Next' }))
  await act(async () => { arrive({ items: [update], next_before: null }) })
  await pass(6 * 60_000)
  mockList.mockImplementation(() => new Promise(() => undefined))
  await user.click(screen.getByRole('button', { name: 'Previous' }))
  expect(historyTable()).toHaveAttribute('aria-busy', 'true')
  expect(screen.getByRole('button', { name: 'Previous' })).toBeVisible()
})

it('says when nothing was imported yet', async () => {
  mockList.mockResolvedValue({ items: [], next_before: null })
  renderHistory()
  await pass(0)
  const note = screen.getByText('No files have been imported yet.')
  expect(note).toBeVisible()
  expect(note.nextElementSibling).toBeNull() // no empty frame
})

it('offers another try, or sign-in when the session ended', async () => {
  mockList.mockRejectedValueOnce(new ApiError(503, 'SERVICE_UNAVAILABLE', '')).mockRejectedValue(new ApiError(401, 'INVALID_TOKEN', ''))
  const user = renderHistory()
  await pass(0)
  await user.click(screen.getByRole('button', { name: 'Try again' }))
  await pass(0)
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(signInAgain).toHaveBeenCalledOnce()
})

const unavailable = () => new ApiError(503, 'SERVICE_UNAVAILABLE', '')
const reloadHistory = async () => {
  await act(async () => { void client.refetchQueries() })
  await pass(0)
}

it('keeps the list when loading it again fails, and retries', async () => {
  mockList.mockResolvedValue({ items: [job], next_before: null })
  const user = renderHistory()
  await pass(0)
  mockList.mockRejectedValueOnce(unavailable())
  await reloadHistory()
  expect(screen.getByRole('alert')).toBeVisible()
  expect(screen.getByText('new.csv')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Try again' }))
  await pass(0)
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByText('new.csv')).toBeVisible()
})

it.each([401, 403])('takes the list away when loading it again answers %i', async (status) => {
  mockList.mockResolvedValue({ items: [job], next_before: 12 })
  renderHistory()
  await pass(0)
  mockList.mockRejectedValueOnce(new ApiError(status, 'X', ''))
  await reloadHistory()
  expect(screen.getByRole('alert')).toBeVisible()
  expect(screen.queryByRole('table')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Next' })).toBeNull()
})

it('leads back to the newest page when the older one fails to load', async () => {
  mockList.mockImplementation(async (before) => {
    if (before === null) return { items: [job], next_before: 12 }
    throw unavailable()
  })
  const user = renderHistory()
  await pass(0)
  await user.click(screen.getByRole('button', { name: 'Next' }))
  await pass(0)
  expect(screen.getByRole('alert')).toBeVisible()
  expect(screen.queryByRole('table')).toBeNull()
  expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Previous' }))
  await pass(0)
  expect(screen.getByText('new.csv')).toBeVisible()
  expect(screen.queryByRole('alert')).toBeNull()
})

it.each([401, 403])('takes the paging away with the rows when an older page answers %i on reload', async (status) => {
  let rejected = false
  mockList.mockImplementation(async (before) => {
    if (before === null) return { items: [job], next_before: 12 }
    if (rejected) throw new ApiError(status, 'X', '')
    return { items: [update], next_before: null }
  })
  const user = renderHistory()
  await pass(0)
  await user.click(screen.getByRole('button', { name: 'Next' }))
  await pass(0)
  expect(screen.getByText('results.xlsx')).toBeVisible()
  rejected = true
  await reloadHistory()
  expect(screen.getByRole('alert')).toBeVisible()
  expect(screen.queryByRole('table')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Previous' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Next' })).toBeNull()
})
