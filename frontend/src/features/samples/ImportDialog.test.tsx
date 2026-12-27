import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { ApiError } from '../../shared/api/client'
import { commitImport, getImportJob, listImportJobs, previewImport, type ImportJobDetail } from './importApi'
import { maxImportBytes } from './importCopy'
import ImportDialog from './ImportDialog'

vi.mock('./ImportTemplate', () => ({
  ImportTemplate: ({ listQuery, updateScope, userId }: { listQuery: string; updateScope: string | null; userId: number }) => <>
    <span>list query: [{listQuery}]</span>
    <span>template for user {userId}: {String(updateScope)}</span>
  </>,
}))
vi.mock('./importApi', async (importOriginal) => ({
  ...await importOriginal<typeof import('./importApi')>(),
  previewImport: vi.fn(),
  commitImport: vi.fn(),
  getImportJob: vi.fn(),
  listImportJobs: vi.fn(),
}))

const file = new File(['sample_id,AFB1\nABC,1\n'], 'batch.csv')
const diagnostics = { failed_rows: [], unmatched_sample_ids: [] }
const preview = {
  ...diagnostics, total_rows: 2, valid_rows: 2, duplicate_sample_ids: [], blank_toxin_cells: 0, ignored_columns: [], preview_token: 'proof',
}
const failure = { row_number: 3, sample_id: 'OTHER-2', code: 'DUPLICATE_REQUIRES_CONFIRMATION', import_error: 'Existing ID', raw_row: {} }
const job: ImportJobDetail = {
  ...diagnostics, id: 12, user_name: 'Ann', filename: 'batch.csv', mode: 'create', status: 'completed', error_code: null, total_rows: 2, processed_rows: 2,
  created_count: 1, overwritten_count: 0, updated_count: 0, skipped_count: 0, unmatched_count: 0, failed_count: 0, created_at: '2026-12-25T08:00:00Z',
}
const query = '/samples/import?province=Bangkok&page=2'
const signInAgain = vi.fn()
const mockPreview = vi.mocked(previewImport)
const mockCommit = vi.mocked(commitImport)
const mockJob = vi.mocked(getImportJob)
const mockHistory = vi.mocked(listImportJobs)

const onJob = vi.fn()
const onClose = vi.fn()

function renderImport({ canCreate = true, canUpdate = true, entry = query, scope = 'lab_all_samples', updateScope = scope, jobId = null }: {
  canCreate?: boolean; canUpdate?: boolean; entry?: string; scope?: string; updateScope?: string; jobId?: number | null
} = {}) {
  const user = userEvent.setup({ applyAccept: false })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } })
  const view = render(<QueryClientProvider client={client}><LocaleProvider><MemoryRouter initialEntries={[entry]}>
    <Routes>
      <Route element={<Outlet context={{ token: 'test-token', scope, canCreate, canUpdate, updateScope: canUpdate ? updateScope : null, userId: 7, signInAgain }} />}>
        <Route path="/samples/import" element={<ImportDialog jobId={jobId} onJob={onJob} onClose={onClose} />} />
        <Route path="/guide" element={<h1>The guide</h1>} />
      </Route>
    </Routes>
  </MemoryRouter></LocaleProvider></QueryClientProvider>)
  return { user, ...view }
}

const dialog = () => screen.getByRole('dialog', { name: 'Import samples' })
const heading = (name: string) => screen.getByRole('heading', { name })
const anotherFile = () => screen.getByRole('button', { name: 'Choose another file' })
const recentButton = () => screen.getByRole('button', { name: 'Recent imports' })
function escape() { fireEvent(dialog(), new Event('cancel', { cancelable: true })) }
function unloadBlocked() {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

function picker() { return screen.getByLabelText('Choose or drop a file') }
function check() { return screen.getByRole('button', { name: 'Check file' }) }
function save() { return screen.getByRole('button', { name: 'Confirm import' }) }
async function review(user: ReturnType<typeof userEvent.setup>) {
  await user.upload(picker(), file)
  await user.click(check())
  await screen.findByRole('heading', { name: 'Review import' })
}

const stepLabels = ['Mode and template', 'File', 'Review', 'Result'] as const

function steps() { return within(screen.getByRole('list', { name: 'Import steps' })).getAllByRole('listitem') }

function expectSteps(current: number, markers: readonly [string, string, string, string], done: readonly [boolean, boolean, boolean, boolean]) {
  const items = steps()
  for (let i = 0; i < 4; i++) {
    const li = items[i]
    if (!li) throw new Error(`Missing step item ${i}`)
    expect(li.textContent).toBe(`${markers[i]}${stepLabels[i]}`)
    expect(li).toHaveAttribute('data-done', String(done[i]))
    if (i === current) expect(li).toHaveAttribute('aria-current', 'step')
    else expect(li).not.toHaveAttribute('aria-current')
  }
}

function statValue(label: string) {
  const term = screen.getByText(label, { selector: 'dt' })
  const value = term.nextElementSibling
  if (!value) throw new Error(`No value next to ${label}`)
  return value
}

beforeEach(() => {
  mockHistory.mockResolvedValue({ items: [], next_before: null })
  mockJob.mockResolvedValue(job)
})
afterEach(() => vi.resetAllMocks())

it('requires duplicate policy, sends the original file once and shows how its import went', async () => {
  mockPreview.mockResolvedValue({ ...preview, duplicate_sample_ids: ['A+01'] })
  mockCommit.mockResolvedValue(job)
  mockJob.mockResolvedValue({ ...job, failed_rows: [failure] })
  const { user } = renderImport()
  expect(screen.getByRole('link', { name: 'How importing works' })).toHaveAttribute('href', '/guide#import')
  expect(dialog()).toHaveAccessibleDescription('Register samples or update laboratory results from a spreadsheet. How importing works')
  expect(heading('Import samples')).toHaveFocus()
  expect(screen.getByText('list query: [province=Bangkok&page=2]')).toBeVisible()
  expect(check()).toBeDisabled()
  await review(user)
  expect(screen.queryByLabelText('Choose or drop a file')).toBeNull()
  expect(screen.queryByRole('radio', { name: 'Register new samples' })).toBeNull()
  expect(screen.getByText('batch.csv')).toBeVisible()
  expect(onJob).not.toHaveBeenCalled()
  expect(screen.getByRole('heading', { name: 'Review import' })).toHaveFocus()
  expect(screen.getByText('A+01')).toBeVisible()
  expect(screen.getByRole('radio', { name: 'Skip existing samples', description: 'Keep existing records unchanged.' })).toBeInTheDocument()
  expect(save()).toBeDisabled()
  await user.click(screen.getByRole('radio', { name: 'Overwrite existing samples' }))
  expect(screen.getByRole('radio', { name: 'Overwrite existing samples' })).toBeChecked()
  expect(screen.getByText(/Blank sample details/)).toBeVisible()
  await user.dblClick(save())
  expect(mockCommit).toHaveBeenCalledExactlyOnceWith(
    { mode: 'create', file, ids: ['A+01'], token: 'proof', policy: 'overwrite' }, 'test-token', expect.any(AbortSignal),
  )
  expect(await screen.findByRole('heading', { name: 'Import results' })).toHaveFocus()
  expect(await screen.findByText('Existing ID')).toBeVisible()
  expect(mockJob).toHaveBeenCalledExactlyOnceWith(12, 'test-token', expect.any(AbortSignal))
  expect(onJob).toHaveBeenCalledExactlyOnceWith(12)
  await user.click(screen.getByRole('button', { name: 'Start another import' }))
  expect(check()).toBeDisabled()
  expect(heading('Choose a file')).toHaveFocus()
  expect(onJob).toHaveBeenCalledOnce()
  expect(onClose).not.toHaveBeenCalled()
})

it('supports update-only accounts, lists unmatched IDs, and reports when no rows were written', async () => {
  const { preview_token: _proof, ...updatePreview } = preview
  mockPreview.mockResolvedValue({ ...updatePreview, unmatched_sample_ids: ['MISSING'] })
  mockCommit.mockResolvedValue({ ...job, mode: 'update' })
  const { user } = renderImport({ canCreate: false })
  expect(screen.queryByRole('radio')).toBeNull()
  expect(heading('Update lab results')).toBeVisible()
  expect(screen.queryByRole('heading', { name: 'When to use this?' })).toBeNull()
  expect(screen.getByText('For samples already in the system that now have lab results.')).toBeVisible()
  expect(screen.getByText(/A blank cell/)).toBeVisible()
  await review(user)
  expect(screen.getByText('MISSING')).toBeVisible()
  await user.click(save())
  expect(mockCommit).toHaveBeenCalledExactlyOnceWith({ mode: 'update', file }, 'test-token', expect.any(AbortSignal))
  expect(await screen.findByRole('heading', { name: 'Import results' })).toBeVisible()
})

it('blocks overwrite and the history for a create-only account and saving a file with no valid rows', async () => {
  mockPreview.mockResolvedValue({ ...preview, valid_rows: 0, failed_rows: [failure], duplicate_sample_ids: ['OLD'] })
  const { user } = renderImport({ canUpdate: false })
  expect(screen.queryByRole('radio')).toBeNull()
  expect(heading('Register new samples')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Recent imports' })).toBeNull()
  await review(user)
  expect(screen.queryByRole('radio', { name: 'Overwrite existing samples' })).toBeNull()
  await user.click(screen.getByRole('radio', { name: 'Skip existing samples' }))
  expect(save()).toBeDisabled()
  expect(screen.getByRole('cell', { name: 'OTHER-2' })).toBeVisible()
})

it('rejects unsupported, empty, oversized and multi-file drops before calling the API', async () => {
  const { user } = renderImport()
  const huge = new File(['x'], 'huge.xlsx')
  Object.defineProperty(huge, 'size', { value: maxImportBytes + 1 })
  for (const [candidate, text] of [
    [new File(['x'], 'legacy.xls'), 'Choose a .csv or .xlsx file'],
    [new File([], 'empty.csv'), 'The file is empty'],
    [huge, 'The file exceeds 20 MiB'],
  ] as const) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- Each selection replaces the file in this form.
    await user.upload(picker(), candidate)
    expect(screen.getByRole('alert')).toHaveTextContent(text)
    expect(check()).toBeDisabled()
  }
  fireEvent.drop(picker(), { dataTransfer: { files: [file, huge] } })
  expect(screen.getByRole('alert')).toHaveTextContent('Choose one file')
  fireEvent.change(picker(), { target: { files: [] } })
  expect(mockPreview).not.toHaveBeenCalled()
})

it('discards a stale preview on mode changes and aborts the latest request on unmount', async () => {
  let release: (value: typeof preview) => void = () => { throw new Error('Preview was not started') }
  mockPreview.mockImplementation(() => new Promise(resolve => { release = resolve }))
  const { user, unmount } = renderImport()
  const input = picker()
  await user.upload(input, file)
  expect(input).toHaveValue('')
  await user.click(check())
  expect(screen.getByText('Checking file…')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Check file' })).toBeNull()
  expectSteps(1, ['✓', '2', '3', '4'], [true, false, false, false])
  await user.click(screen.getByRole('radio', { name: 'Update lab results' }))
  expect(mockPreview.mock.calls[0]?.[3].aborted).toBe(true)
  await act(async () => release(preview))
  expect(screen.queryByRole('heading', { name: 'Review import' })).toBeNull()
  expect(picker()).toBe(input)
  await user.upload(picker(), file)
  await user.click(check())
  unmount()
  expect(mockPreview.mock.calls[1]?.[3].aborted).toBe(true)
})

it('allows recheck for an expired preview and requires investigation after an ambiguous commit', async () => {
  mockPreview.mockResolvedValue(preview)
  mockCommit.mockRejectedValueOnce(new ApiError(422, 'PREVIEW_INVALID', '', 'preview-old'))
    .mockRejectedValueOnce(new ApiError(504, 'HTTP_504', '', 'proxy-7'))
  const { user } = renderImport()
  await review(user)
  await user.click(save())
  expect(screen.getByRole('alert')).toHaveTextContent('Check the file again')
  expect(screen.getByText('preview-old')).toBeVisible()
  expect(heading('Choose a file')).toHaveFocus()
  await user.click(check())
  await screen.findByRole('heading', { name: 'Review import' })
  await user.click(save())
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent('Look for it under Recent imports')
  expect(alert).toHaveTextContent('proxy-7')
  expect(heading('Import results')).toHaveFocus()
  expectSteps(3, ['✓', '✓', '✓', '4'], [true, true, true, false])
  expect(screen.queryByRole('button', { name: 'Confirm import' })).toBeNull()
  expect(mockCommit).toHaveBeenCalledTimes(2)
  expect(onJob).not.toHaveBeenCalled()
  await user.click(recentButton())
  expect(heading('Recent imports')).toHaveFocus()
  expect(screen.queryByRole('list', { name: 'Import steps' })).toBeNull()
  expect(screen.queryByRole('alert')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Back to import' }))
  expect(heading('Import results')).toHaveFocus()
  expect(screen.getByRole('alert')).toHaveTextContent('proxy-7')
})

it('asks for the list again after a commit, so a file that did arrive shows up', async () => {
  mockPreview.mockResolvedValue(preview)
  mockCommit.mockRejectedValue(new ApiError(504, 'HTTP_504', ''))
  const { user } = renderImport()
  await user.click(recentButton())
  await screen.findByText('No files have been imported yet.')
  await user.click(screen.getByRole('button', { name: 'Back to import' }))
  await review(user)
  await user.click(save())
  await user.click(recentButton())
  await waitFor(() => expect(mockHistory).toHaveBeenCalledTimes(2))
})

it('offers no recent imports after an uncertain result to an account that cannot see them', async () => {
  mockPreview.mockResolvedValue(preview)
  mockCommit.mockRejectedValue(new ApiError(504, 'HTTP_504', ''))
  const { user } = renderImport({ canUpdate: false })
  await review(user)
  await user.click(save())
  await screen.findByRole('alert')
  expect(screen.queryByRole('button', { name: 'Recent imports' })).toBeNull()
})

it.each([
  [400, 'VALIDATION_ERROR', 'request was rejected'],
  [401, 'INVALID_TOKEN', 'session has expired'],
  [403, 'INSUFFICIENT_PERMISSION', 'cannot perform this import'],
  [408, 'UPLOAD_TIMEOUT', 'took too long to arrive'],
  [413, 'FILE_TOO_LARGE', 'Split the file'],
  [422, 'INVALID_FILE_FORMAT', 'required columns'],
  [429, 'RATE_LIMIT_EXCEEDED', 'service is busy'],
  [503, 'SERVICE_UNAVAILABLE', 'could not be checked'],
] as const)('shows preview HTTP %s and session repair where applicable', async (status, code, text) => {
  mockPreview.mockRejectedValue(new ApiError(status, code, 'API detail', 'req'))
  const { user } = renderImport()
  await user.upload(picker(), file)
  await user.click(check())
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent(text)
  expect(alert).toHaveTextContent('req')
  if (status === 401) {
    await user.click(within(alert).getByRole('button', { name: 'Sign in' }))
    expect(signInAgain).toHaveBeenCalledOnce()
  } else {
    expect(within(alert).queryByRole('button', { name: 'Sign in' })).toBeNull()
  }
})

it('asks before closing while the file is being sent, for the button and for Escape', async () => {
  mockPreview.mockResolvedValue(preview)
  mockCommit.mockImplementation(() => new Promise(() => {}))
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  const { user } = renderImport()
  try {
    await review(user)
    await user.click(save())
    expect(unloadBlocked()).toBe(true)
    expect(heading('Review import')).toHaveFocus()
    expect(screen.getByText('Sending file…')).toBeVisible()
    expect(screen.getByText('batch.csv')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Choose another file' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Confirm import' })).toBeNull()
    expectSteps(2, ['✓', '✓', '3', '4'], [true, true, false, false])
    await user.click(screen.getByRole('button', { name: 'Close' }))
    escape()
    await user.click(screen.getByRole('link', { name: 'How importing works' }))
    expect(confirm.mock.calls).toEqual(Array(3).fill(['The file is still being sent. Close this window?']))
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByText('Sending file…')).toBeVisible()
    confirm.mockReturnValue(true)
    await user.click(screen.getByRole('button', { name: 'Close' }))
    escape()
    expect(onClose).toHaveBeenCalledTimes(2)
    await user.click(screen.getByRole('link', { name: 'How importing works' }))
    expect(heading('The guide')).toBeVisible()
    expect(mockCommit.mock.calls[0]?.[2].aborted).toBe(true)
  } finally {
    confirm.mockRestore()
  }
})

it('closes at once when nothing is being sent', async () => {
  const confirm = vi.spyOn(window, 'confirm')
  mockPreview.mockResolvedValue(preview)
  mockCommit.mockResolvedValue({ ...job, status: 'processing' })
  mockJob.mockResolvedValue({ ...job, status: 'processing' })
  const { user } = renderImport()
  await user.click(screen.getByRole('button', { name: 'Close' }))
  await review(user)
  escape()
  await user.click(save())
  await screen.findByText(/You can close this window/)
  await user.click(screen.getByRole('button', { name: 'Close' }))
  expect(onClose).toHaveBeenCalledTimes(3)
  expect(confirm).not.toHaveBeenCalled()
  confirm.mockRestore()
})

it('follows the guide link without a question when nothing is being sent', async () => {
  const { user } = renderImport()
  await user.click(screen.getByRole('link', { name: 'How importing works' }))
  expect(heading('The guide')).toBeVisible()
})

it('goes back from the review to choose another file, keeping the mode', async () => {
  mockPreview.mockResolvedValue(preview)
  const { user } = renderImport()
  await user.click(screen.getByRole('radio', { name: 'Update lab results' }))
  await review(user)
  await user.click(anotherFile())
  expect(heading('Choose a file')).toHaveFocus()
  expect(screen.getByRole('radio', { name: 'Update lab results' })).toBeChecked()
  expect(check()).toBeDisabled()
  expect(screen.queryByText('batch.csv')).toBeNull()
  expect(onJob).not.toHaveBeenCalled()
})

it('starts each new screen at the top of the pop-up', async () => {
  mockPreview.mockResolvedValue(preview)
  const { user } = renderImport()
  const body = screen.getByRole('list', { name: 'Import steps' }).parentElement?.parentElement
  if (!body) throw new Error('No scrolling body')
  body.scrollTop = 120
  await user.upload(picker(), file)
  expect(body.scrollTop).toBe(120)
  await user.click(check())
  await screen.findByRole('heading', { name: 'Review import' })
  expect(body.scrollTop).toBe(0)
})

it('tells an account that may not import so, with no form', () => {
  renderImport({ canCreate: false, canUpdate: false })
  expect(dialog()).toHaveTextContent('You do not have permission to import samples.')
  expect(dialog()).not.toHaveAccessibleDescription()
  expect(screen.queryByRole('link')).toBeNull()
  expect(screen.queryByRole('list', { name: 'Import steps' })).toBeNull()
  expect(screen.queryByLabelText('Choose or drop a file')).toBeNull()
  expect(screen.getAllByRole('button').map(button => button.getAttribute('aria-label'))).toEqual(['Close'])
})

it('shows the import it was opened on, and goes back to the form from it', async () => {
  const { user } = renderImport({ jobId: 12 })
  expect(await screen.findByText('batch.csv · Import no. 12')).toBeVisible()
  expectSteps(3, ['✓', '✓', '✓', '4'], [true, true, true, false])
  expect(screen.queryByLabelText('Choose or drop a file')).toBeNull()
  expect(onJob).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Start another import' }))
  expect(onJob).not.toHaveBeenCalled()
  expect(heading('Choose a file')).toHaveFocus()
})

it.each([
  [429, 'RATE_LIMIT_EXCEEDED', 'service is busy'],
  [409, 'IMPORT_IN_PROGRESS', 'previous import is still being saved'],
  [408, 'UPLOAD_TIMEOUT', 'nothing was saved'],
] as const)('retains the confirmed preview, selected policy and blank-cells tick when the server did not take the file (%s)', async (status, code, text) => {
  mockPreview.mockResolvedValue({ ...preview, duplicate_sample_ids: ['ABC'], blank_toxin_cells: 3 })
  mockCommit.mockRejectedValueOnce(new ApiError(status, code, '')).mockResolvedValueOnce(job)
  const { user } = renderImport()
  await review(user)
  await user.click(screen.getByRole('checkbox'))
  await user.click(screen.getByRole('radio', { name: 'Skip existing samples' }))
  expect(screen.getByRole('checkbox')).toBeChecked()
  expect(screen.queryByText(/Blank sample details/)).toBeNull()
  await user.click(save())
  expect(screen.getByRole('alert')).toHaveTextContent(text)
  expect(screen.getByRole('radio', { name: 'Skip existing samples' })).toBeChecked()
  expect(screen.getByRole('checkbox')).toBeChecked()
  await user.click(save())
  expect(await screen.findByRole('heading', { name: 'Import results' })).toBeVisible()
  expect(mockPreview).toHaveBeenCalledOnce()
})

it('accepts a dropped file, prevents native drag navigation, and falls back to the base list for invalid criteria', async () => {
  mockPreview.mockRejectedValue(new Error('offline'))
  const { user } = renderImport({ entry: '/samples/import?page=-1' })
  expect(screen.getByText('list query: []')).toBeVisible()
  expect(fireEvent.dragOver(picker())).toBe(false)
  expect(fireEvent.drop(picker(), { dataTransfer: { files: [file] } })).toBe(false)
  await user.click(check())
  expect(screen.getByRole('alert')).toHaveTextContent('could not be checked')
  await user.click(screen.getByRole('radio', { name: 'Update lab results' }))
  await user.click(screen.getByRole('radio', { name: 'Register new samples' }))
  expect(check()).toBeDisabled()
})

it('surfaces discarded response state only for the active account while a commit is pending', async () => {
  mockPreview.mockImplementationOnce(async (_mode, _file, _token, signal) =>
    new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true })))
    .mockResolvedValue(preview)
  let release: (data: typeof job) => void = () => { throw new Error('Commit was not started') }
  mockCommit.mockImplementation(() => new Promise(resolve => { release = resolve }))
  const { user, unmount } = renderImport()
  await user.upload(picker(), file)
  await user.click(check())
  await user.click(screen.getByRole('radio', { name: 'Update lab results' }))
  expect(screen.queryByRole('alert')).toBeNull()
  await user.click(screen.getByRole('radio', { name: 'Register new samples' }))
  await review(user)
  await user.click(save())
  unmount()
  await act(async () => release(job))
  expect(mockCommit.mock.calls[0]?.[2].aborted).toBe(true)
  expect(onJob).not.toHaveBeenCalled()
})

it('treats a malformed commit response as uncertain even without a request ID', async () => {
  mockPreview.mockResolvedValue(preview)
  mockCommit.mockRejectedValue(new Error('Invalid import job response'))
  const { user } = renderImport()
  await review(user)
  await user.click(save())
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent(/Look for it under Recent imports/)
  expect(alert).not.toHaveTextContent(/request id/i)
})

it('coalesces repeated check and commit events even before the pending UI paints', async () => {
  let resolvePreview: (data: typeof preview) => void = () => { throw new Error('Preview did not start') }
  mockPreview.mockImplementation(() => new Promise(resolve => { resolvePreview = resolve }))
  mockCommit.mockImplementation(() => new Promise(() => {}))
  const { user } = renderImport()
  await user.upload(picker(), file)
  const previewButton = check()
  act(() => {
    previewButton.click()
    previewButton.click()
  })
  expect(mockPreview).toHaveBeenCalledOnce()
  await act(async () => resolvePreview(preview))
  const commitButton = save()
  act(() => {
    commitButton.click()
    commitButton.click()
  })
  expect(mockCommit).toHaveBeenCalledOnce()
})

it('tracks the four-step indicator from file selection through results', async () => {
  mockPreview.mockResolvedValue(preview)
  mockCommit.mockResolvedValue(job)
  const { user } = renderImport()
  expectSteps(0, ['1', '2', '3', '4'], [false, false, false, false])
  expect(screen.queryByText('Checking file…')).toBeNull()
  await user.upload(picker(), file)
  expectSteps(1, ['✓', '2', '3', '4'], [true, false, false, false])
  await user.click(check())
  await screen.findByRole('heading', { name: 'Review import' })
  expect(screen.getByRole('heading', { name: 'Review import' })).toHaveAttribute('tabindex', '-1')
  expectSteps(2, ['✓', '✓', '3', '4'], [true, true, false, false])
  await user.click(save())
  await screen.findByRole('heading', { name: 'Import results' })
  expect(screen.getByRole('heading', { name: 'Import results' })).toHaveAttribute('tabindex', '-1')
  expectSteps(3, ['✓', '✓', '✓', '4'], [true, true, true, false])
})

it('summarises the review with file, validation, duplicate, and error counts', async () => {
  mockPreview.mockResolvedValue({
    total_rows: 7, valid_rows: 5, duplicate_sample_ids: ['A+01', 'A+02'],
    failed_rows: [failure, { ...failure, row_number: 4, sample_id: 'X-1' }, { ...failure, row_number: 5, sample_id: 'X-2' }],
    unmatched_sample_ids: ['MISSING'], preview_token: 'proof', blank_toxin_cells: 0, ignored_columns: [],
  })
  const { user } = renderImport()
  await review(user)
  expect(statValue('Rows in file')).toHaveTextContent('7')
  expect(statValue('Passed checks')).toHaveTextContent('5')
  expect(statValue('Existing Sample IDs')).toHaveTextContent('2')
  expect(statValue('Rows with errors')).toHaveTextContent('3')
})

it('switches import mode and reflects the choice in radios and help text', async () => {
  const { user } = renderImport()
  expect(screen.getByRole('radio', { name: 'Register new samples' })).toBeChecked()
  expect(screen.getByRole('radio', { name: 'Update lab results' })).not.toBeChecked()
  expect(screen.getByText('For samples that are not in the system yet.')).toBeVisible()
  expect(screen.getByText(/Include Sample ID, commodity/)).toBeVisible()
  expect(screen.getByText(/The template has the sample details only\. To include lab results, add one column for each toxin you tested, named with its code, such as AFB1\. A blank cell in a toxin column is saved as <LOD, and a sample with toxin columns becomes Completed\./)).toBeVisible()
  await user.click(screen.getByRole('radio', { name: 'Update lab results' }))
  expect(screen.getByRole('radio', { name: 'Update lab results' })).toBeChecked()
  expect(screen.getByRole('radio', { name: 'Register new samples' })).not.toBeChecked()
  expect(screen.getByText(/A blank cell/)).toBeVisible()
  await user.click(screen.getByRole('radio', { name: 'Register new samples' }))
  expect(screen.getByRole('radio', { name: 'Register new samples' })).toBeChecked()
})

it('rejects a dot-csv suffix that is not a real extension and accepts an exact-limit file', async () => {
  const { user } = renderImport()
  await user.upload(picker(), new File(['x'], 'data.csv.bak'))
  expect(screen.getByRole('alert')).toHaveTextContent('Choose a .csv or .xlsx file')
  const exact = new File(['x'], 'ok.csv')
  Object.defineProperty(exact, 'size', { value: maxImportBytes })
  await user.upload(picker(), exact)
  expect(screen.queryByRole('alert')).toBeNull()
  expect(check()).toBeEnabled()
})

it('ignores a drop that carries no files without crashing', () => {
  renderImport()
  fireEvent.drop(picker(), { dataTransfer: { files: null } })
  expect(check()).toBeDisabled()
  expect(mockPreview).not.toHaveBeenCalled()
})

it.each([
  [422, 'INVALID_FILE_FORMAT'],
  [400, 'VALIDATION_ERROR'],
] as const)('attaches the server detail to format and request failures', async (status, code) => {
  mockPreview.mockRejectedValue(new ApiError(status, code, 'API detail', 'req'))
  const { user } = renderImport()
  await user.upload(picker(), file)
  await user.click(check())
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent('API detail')
  expect(screen.getByText('API detail').tagName).toBe('P')
})

it('names only the missing columns and points to the template', async () => {
  mockPreview.mockRejectedValue(new ApiError(422, 'INVALID_FILE_FORMAT', 'missing columns: province', 'req', [], ['province']))
  const { user } = renderImport()
  await user.upload(picker(), file)
  await user.click(check())
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent('province')
  expect(alert).toHaveTextContent('Download the template')
  expect(alert).not.toHaveTextContent('sub_type')
  expect(alert).not.toHaveTextContent('missing columns: province')
})

it('omits the server detail for operational failures', async () => {
  mockPreview.mockRejectedValue(new ApiError(429, 'RATE_LIMIT_EXCEEDED', 'API detail', 'req'))
  const { user } = renderImport()
  await user.upload(picker(), file)
  await user.click(check())
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent('service is busy')
  expect(alert).not.toHaveTextContent('API detail')
})

it('removes the beforeunload guard once the committing state ends', async () => {
  mockPreview.mockResolvedValue(preview)
  mockCommit.mockImplementation(() => new Promise(() => {}))
  const { user, unmount } = renderImport()
  await review(user)
  await user.click(save())
  expect(screen.getByText('Sending file…')).toBeVisible()
  unmount()
  expect(unloadBlocked()).toBe(false)
})

it('does not block navigation before a commit starts', () => {
  renderImport()
  expect(unloadBlocked()).toBe(false)
})

it('auto-selects the skip policy for a file without duplicates', async () => {
  mockPreview.mockResolvedValue(preview)
  mockCommit.mockResolvedValue(job)
  const { user } = renderImport()
  await review(user)
  expect(screen.queryByText('How should existing samples be handled?')).toBeNull()
  await user.click(save())
  await screen.findByRole('heading', { name: 'Import results' })
  expect(mockCommit).toHaveBeenCalledWith(
    { mode: 'create', file, ids: [], token: 'proof', policy: 'skip' }, 'test-token', expect.any(AbortSignal),
  )
})

it('lists ignored columns with spelling help only when the preview reports them', async () => {
  mockPreview.mockResolvedValueOnce(preview)
    .mockResolvedValueOnce({ ...preview, ignored_columns: ['AFB2x', 'comment', 'AFB2x'] })
  const { user } = renderImport()
  await review(user)
  expect(screen.queryByRole('list', { name: 'Columns with values that will not be imported' })).toBeNull()
  expect(screen.queryByText('If a toxin you tested is listed here, check how its column name is spelled and that it has only one column. A name like col_3 means that the third column has no name.')).toBeNull()

  await user.click(anotherFile())
  await user.upload(picker(), file)
  await user.click(check())
  const list = await screen.findByRole('list', { name: 'Columns with values that will not be imported' })
  expect(within(list).getAllByRole('listitem').map(item => item.textContent)).toEqual(['AFB2x', 'comment'])
  expect(screen.getByText('Columns with values that will not be imported (2)')).toBeVisible()
  expect(screen.getByText('If a toxin you tested is listed here, check how its column name is spelled and that it has only one column. A name like col_3 means that the third column has no name.')).toBeVisible()
  expect(screen.queryByRole('checkbox')).toBeNull()
})

it('gates saving on the blank-cells checkbox with the exact title, note and formatted count, operable by keyboard', async () => {
  mockPreview.mockResolvedValue({ ...preview, blank_toxin_cells: 1234 })
  mockCommit.mockResolvedValue(job)
  const { user } = renderImport()
  await review(user)
  const checkbox = screen.getByRole('checkbox', {
    name: 'I understand that blank toxin cells are saved as <LOD (not detected). The rows that passed have 1,234.',
    description: 'If a toxin was not tested, delete its column from the file and check the file again.',
  })
  expect(screen.getAllByRole('checkbox')).toHaveLength(1)
  expect(checkbox).not.toBeChecked()
  expect(save()).toBeDisabled()
  await user.click(save())
  expect(mockCommit).not.toHaveBeenCalled()

  checkbox.focus()
  expect(checkbox).toHaveFocus()
  await user.keyboard(' ')
  expect(checkbox).toBeChecked()
  expect(save()).toBeEnabled()

  await user.keyboard(' ')
  expect(checkbox).not.toBeChecked()
  expect(save()).toBeDisabled()

  await user.click(checkbox)
  expect(checkbox).toBeChecked()
  expect(save()).toBeEnabled()
  await user.click(save())
  await screen.findByRole('heading', { name: 'Import results' })
  expect(mockCommit).toHaveBeenCalledExactlyOnceWith(
    { mode: 'create', file, ids: [], token: 'proof', policy: 'skip' }, 'test-token', expect.any(AbortSignal),
  )
})

it('combines the blank-cells confirmation with the valid-row and duplicate-policy conditions', async () => {
  mockPreview.mockResolvedValueOnce({ ...preview, valid_rows: 0, blank_toxin_cells: 2 })
    .mockResolvedValueOnce({ ...preview, duplicate_sample_ids: ['ABC'], blank_toxin_cells: 2 })
  const { user } = renderImport()
  await review(user)
  const zeroValidBox = screen.getByRole('checkbox')
  await user.click(zeroValidBox)
  expect(zeroValidBox).toBeChecked()
  expect(save()).toBeDisabled()

  await user.click(anotherFile())
  await user.upload(picker(), file)
  await user.click(check())
  const policyBox = await screen.findByRole('checkbox')
  expect(policyBox).not.toBeChecked()
  await user.click(policyBox)
  expect(policyBox).toBeChecked()
  expect(save()).toBeDisabled()

  await user.click(screen.getByRole('radio', { name: 'Skip existing samples' }))
  expect(save()).toBeEnabled()
  await user.click(policyBox)
  expect(policyBox).not.toBeChecked()
  expect(save()).toBeDisabled()
})

it('starts the blank-cells checkbox unticked for each newly checked file in update mode', async () => {
  const { preview_token: _proof, ...updatePreview } = preview
  mockPreview.mockResolvedValue({ ...updatePreview, blank_toxin_cells: 5 })
  mockCommit.mockResolvedValue(job)
  const { user } = renderImport({ canCreate: false })
  await review(user)
  await user.click(screen.getByRole('checkbox'))
  expect(save()).toBeEnabled()

  await user.click(anotherFile())
  await user.upload(picker(), file)
  await user.click(check())
  await waitFor(() => expect(mockPreview).toHaveBeenCalledTimes(2))
  await waitFor(() => {
    expect(screen.getByRole('checkbox')).not.toBeChecked()
    expect(save()).toBeDisabled()
  })

  await user.click(screen.getByRole('checkbox'))
  await user.click(save())
  await screen.findByRole('heading', { name: 'Import results' })
  expect(mockCommit).toHaveBeenCalledExactlyOnceWith({ mode: 'update', file }, 'test-token', expect.any(AbortSignal))
})

it('shows the blank-cells confirmation and ignored columns in Thai', async () => {
  window.localStorage.setItem('agriscan-locale', 'th')
  mockPreview.mockResolvedValue({ ...preview, blank_toxin_cells: 2500, ignored_columns: ['AFB2x'] })
  const { user } = renderImport()
  await user.upload(screen.getByLabelText('เลือกหรือลากไฟล์มาวาง'), file)
  await user.click(screen.getByRole('button', { name: 'ตรวจไฟล์' }))
  await screen.findByRole('heading', { name: 'ตรวจสอบก่อนนำเข้า' })

  expect(screen.getByRole('list', { name: 'คอลัมน์ที่มีค่าไม่ถูกนำเข้า' })).toHaveTextContent('AFB2x')
  expect(screen.getByText('หากมีสารพิษที่ตรวจอยู่ในรายการนี้ ให้ตรวจตัวสะกดของชื่อคอลัมน์ และดูว่าสารนั้นมีเพียงคอลัมน์เดียว ชื่ออย่าง col_3 หมายถึงคอลัมน์ที่สามซึ่งไม่มีชื่อ')).toBeVisible()
  const checkbox = screen.getByRole('checkbox', {
    name: 'รับทราบว่าช่องสารพิษที่ว่างจะบันทึกเป็น <LOD (ตรวจไม่พบ) แถวที่ผ่านการตรวจมี 2,500 ช่อง',
    description: 'หากไม่ได้ตรวจสารใด ให้ลบคอลัมน์ของสารนั้นออกจากไฟล์ แล้วตรวจไฟล์อีกครั้ง',
  })
  const thaiSave = screen.getByRole('button', { name: 'ยืนยันนำเข้า' })
  expect(checkbox).not.toBeChecked()
  expect(thaiSave).toBeDisabled()
  await user.click(checkbox)
  expect(thaiSave).toBeEnabled()
})

it('lets the person leave while the import runs, and start another', async () => {
  mockPreview.mockResolvedValue(preview)
  mockCommit.mockResolvedValue({ ...job, status: 'queued' })
  mockJob.mockResolvedValue({ ...job, status: 'processing', processed_rows: 1 })
  const { user } = renderImport()
  await review(user)
  await user.click(save())
  expect(await screen.findByText('1 of 2 rows handled')).toBeVisible()
  expect(unloadBlocked()).toBe(false)
  expectSteps(3, ['✓', '✓', '✓', '4'], [true, true, true, false])
  expect(screen.queryByRole('radio')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Start another import' }))
  expect(check()).toBeDisabled()
  expect(screen.queryByText('1 of 2 rows handled')).toBeNull()
})

it('opens an earlier import from recent imports, or goes back to the form as it was, and hands over only a running one', async () => {
  mockHistory.mockResolvedValue({ items: [{ ...job, status: 'processing' }, { ...job, id: 11, filename: 'older.csv' }], next_before: null })
  mockJob.mockImplementation(async (id) => ({ ...job, id, filename: id === 11 ? 'older.csv' : 'batch.csv' }))
  const { user } = renderImport()
  expect(mockHistory).not.toHaveBeenCalled()
  await user.upload(picker(), file)
  await user.click(recentButton())
  expect(heading('Recent imports')).toHaveFocus()
  expect(screen.queryByLabelText('Choose or drop a file')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Back to import' }))
  expect(heading('Choose a file')).toHaveFocus()
  expect(check()).toBeEnabled()
  expect(onJob).not.toHaveBeenCalled()
  await user.click(recentButton())
  await user.click(await screen.findByRole('button', { name: 'View older.csv (11)' }))
  expect(await screen.findByText('older.csv · Import no. 11')).toBeVisible()
  expect(heading('Import results')).toHaveFocus()
  expect(screen.queryByRole('heading', { name: 'Recent imports' })).toBeNull()
  expect(onJob).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Start another import' }))
  await user.click(recentButton())
  await user.click(await screen.findByRole('button', { name: 'View batch.csv (12)' }))
  expect(onJob).toHaveBeenCalledExactlyOnceWith(12)
  expect(mockPreview).not.toHaveBeenCalled()
})

it.each([
  ['lab_all_samples', 'No. 12 · Register new samples · Ann'],
  ['own_samples', 'No. 12 · Register new samples'],
])('names who imported each file only for an account whose history is the whole lab (%s)', async (updateScope, about) => {
  mockHistory.mockResolvedValue({ items: [job], next_before: null })
  const { user } = renderImport({ updateScope })
  await user.click(recentButton())
  expect((await screen.findByRole('rowheader')).textContent).toBe(`batch.csv${about}`)
})

it('drops a check that is under way when an earlier import is opened', async () => {
  mockHistory.mockResolvedValue({ items: [job], next_before: null })
  mockPreview.mockImplementation(() => new Promise(() => {}))
  const { user } = renderImport()
  await user.upload(picker(), file)
  await user.click(check())
  await user.click(recentButton())
  expect(mockPreview.mock.calls[0]?.[3].aborted).toBe(false)
  await user.click(await screen.findByRole('button', { name: 'View batch.csv (12)' }))
  expect(mockPreview.mock.calls[0]?.[3].aborted).toBe(true)
})

it('gives the template the account and what it may update, not what it may see', () => {
  renderImport({ scope: 'lab_all_samples', updateScope: 'own_samples' })
  expect(screen.getByText('template for user 7: own_samples')).toBeVisible()
})

it('passes sample_type filters to the template query for prefilled Sample IDs', () => {
  renderImport({ entry: '/samples/import?province=Bangkok&sample_type=market&sample_type=field' })
  expect(screen.getByText('list query: [province=Bangkok&sample_type=field&sample_type=market]')).toBeVisible()
})
