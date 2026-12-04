import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Outlet, Route, Routes, type InitialEntry } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { ApiError } from '../../shared/api/client'
import { commitImport, maxImportBytes, previewImport } from './importApi'
import ImportPage from './ImportPage'

vi.mock('./ImportTemplate', () => ({ ImportTemplate: () => null }))
vi.mock('./importApi', async (importOriginal) => ({
  ...await importOriginal<typeof import('./importApi')>(),
  previewImport: vi.fn(),
  commitImport: vi.fn(),
}))

const file = new File(['sample_id,AFB1\nABC,1\n'], 'batch.csv')
const diagnostics = { failed_rows: [], unmatched_sample_ids: [] }
const preview = { ...diagnostics, total_rows: 2, valid_rows: 2, duplicate_sample_ids: [], preview_token: 'proof' }
const failure = { row_number: 3, sample_id: 'OTHER-2', code: 'DUPLICATE_REQUIRES_CONFIRMATION', import_error: 'Existing ID', raw_row: {} }
const result = { ...diagnostics, updated_count: 0, created_count: 1, overwritten_count: 0, skipped_count: 0 }
const query = '/samples/import?province=Bangkok&page=2'
const signInAgain = vi.fn()
const mockPreview = vi.mocked(previewImport)
const mockCommit = vi.mocked(commitImport)

function renderImport(canCreate = true, canUpdate = true, canView = true, entry: InitialEntry = query) {
  const user = userEvent.setup({ applyAccept: false })
  const view = render(<LocaleProvider><MemoryRouter initialEntries={[entry]}>
    <Routes>
      <Route element={<Outlet context={{ token: 'test-token', canCreate, canUpdate, canView, signInAgain }} />}>
        <Route path="/samples/import" element={<ImportPage />} />
        <Route path="/samples" element={<h1>Samples list</h1>} />
      </Route>
    </Routes>
  </MemoryRouter></LocaleProvider>)
  return { user, ...view }
}

function picker() { return screen.getByLabelText('Choose or drop a file') }
function check() { return screen.getByRole('button', { name: 'Check file' }) }
function save() { return screen.getByRole('button', { name: 'Confirm import' }) }
async function review(user: ReturnType<typeof userEvent.setup>) {
  await user.upload(picker(), file)
  await user.click(check())
  await screen.findByRole('heading', { name: 'Review import' })
}

afterEach(() => vi.resetAllMocks())

it('requires duplicate policy and saves the original file once, showing the partial result', async () => {
  mockPreview.mockResolvedValue({ ...preview, duplicate_sample_ids: ['A+01'] })
  mockCommit.mockResolvedValue({ ...result, failed_rows: [failure] })
  const { user } = renderImport()
  expect(screen.getByRole('link', { name: 'Back to samples' })).toHaveAttribute('href', '/samples?province=Bangkok&page=2')
  expect(check()).toBeDisabled()
  await review(user)
  expect(screen.getByRole('heading', { name: 'Review import' })).toHaveFocus()
  expect(screen.getByText('A+01')).toBeVisible()
  expect(save()).toBeDisabled()
  await user.click(screen.getByRole('radio', { name: 'Overwrite existing samples' }))
  expect(screen.getByText(/Blank sample details/)).toBeVisible()
  await user.dblClick(save())
  expect(mockCommit).toHaveBeenCalledExactlyOnceWith(
    { mode: 'create', file, ids: ['A+01'], token: 'proof', policy: 'overwrite' }, 'test-token', expect.any(AbortSignal),
  )
  expect(screen.getByRole('heading', { name: 'Import results' })).toHaveFocus()
  expect(screen.getByText('Existing ID')).toBeVisible()
  expect(screen.getByText(/Some Sample IDs changed/)).toBeVisible()
  expect(screen.getByRole('button', { name: 'Download error report (CSV)' })).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Start another import' }))
  expect(check()).toBeDisabled()
})

it('supports update-only accounts, lists unmatched IDs, and reports when no rows were written', async () => {
  const { preview_token: _proof, ...updatePreview } = preview
  mockPreview.mockResolvedValue({ ...updatePreview, unmatched_sample_ids: ['MISSING'] })
  mockCommit.mockResolvedValue({ ...result, created_count: 0 })
  const { user } = renderImport(false, true, false)
  expect(screen.queryByRole('radio', { name: 'Register new samples' })).toBeNull()
  expect(screen.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', '/')
  expect(screen.getByText(/A blank cell/)).toBeVisible()
  await review(user)
  expect(screen.getByText('MISSING')).toBeVisible()
  await user.click(save())
  expect(mockCommit).toHaveBeenCalledExactlyOnceWith({ mode: 'update', file }, 'test-token', expect.any(AbortSignal))
  expect(screen.getByText('No samples were saved.')).toBeVisible()
})

it('blocks overwrite for a create-only account and saving a file with no valid rows', async () => {
  mockPreview.mockResolvedValue({ ...preview, valid_rows: 0, failed_rows: [failure], duplicate_sample_ids: ['OLD'] })
  const { user } = renderImport(true, false)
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
  await user.click(check())
  await screen.findByRole('heading', { name: 'Review import' })
  await user.click(save())
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent('could not be confirmed')
  expect(alert).toHaveTextContent('proxy-7')
  expect(screen.queryByRole('button', { name: 'Confirm import' })).toBeNull()
  expect(mockCommit).toHaveBeenCalledTimes(2)
})

it.each([
  [400, 'VALIDATION_ERROR', 'request was rejected'],
  [401, 'INVALID_TOKEN', 'session has expired'],
  [403, 'INSUFFICIENT_PERMISSION', 'cannot perform this import'],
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
  }
})

it('keeps a pending commit on the page when leaving is declined', async () => {
  mockPreview.mockResolvedValue(preview)
  mockCommit.mockImplementation(() => new Promise(() => {}))
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  const { user } = renderImport()
  try {
    await review(user)
    await user.click(save())
    const beforeUnload = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(beforeUnload)
    expect(beforeUnload.defaultPrevented).toBe(true)
    fireEvent.drop(picker(), { dataTransfer: { files: [file] } })
    await user.click(screen.getByRole('link', { name: 'Back to samples' }))
    await waitFor(() => expect(confirm).toHaveBeenCalledOnce())
    expect(screen.getByText('Saving…')).toBeVisible()
    expect(screen.getByRole('radio', { name: 'Register new samples' })).toBeDisabled()
    confirm.mockReturnValue(true)
    await user.click(screen.getByRole('link', { name: 'Back to samples' }))
    expect(screen.getByRole('heading', { name: 'Samples list' })).toBeVisible()
  } finally {
    confirm.mockRestore()
  }
})

it('retains the confirmed preview and selected policy when the server rejects commit for rate limiting', async () => {
  mockPreview.mockResolvedValue({ ...preview, duplicate_sample_ids: ['ABC'] })
  mockCommit.mockRejectedValueOnce(new ApiError(429, 'RATE_LIMIT_EXCEEDED', '')).mockResolvedValueOnce(result)
  const { user } = renderImport()
  await review(user)
  await user.click(screen.getByRole('radio', { name: 'Skip existing samples' }))
  await user.click(save())
  expect(screen.getByRole('alert')).toHaveTextContent('service is busy')
  expect(screen.getByRole('radio', { name: 'Skip existing samples' })).toBeChecked()
  await user.click(save())
  expect(await screen.findByRole('heading', { name: 'Import results' })).toBeVisible()
  expect(mockPreview).toHaveBeenCalledOnce()
})

it('accepts a dropped file, prevents native drag navigation, and falls back to the base list for invalid criteria', async () => {
  mockPreview.mockRejectedValue(new Error('offline'))
  const { user } = renderImport(true, true, true, { pathname: '/samples/import', search: '?page=-1', state: { fromSamples: true } })
  expect(screen.getByRole('link', { name: 'Back to samples' })).toHaveAttribute('href', '/samples')
  expect(fireEvent.dragOver(picker())).toBe(false)
  fireEvent.drop(picker(), { dataTransfer: { files: [file] } })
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
  let release: (data: typeof result) => void = () => { throw new Error('Commit was not started') }
  mockCommit.mockImplementation(() => new Promise(resolve => { release = resolve }))
  const { user, unmount } = renderImport(true, true, true, { pathname: '/samples/import', state: { fromSamples: false } })
  await user.upload(picker(), file)
  await user.click(check())
  await user.click(screen.getByRole('radio', { name: 'Update lab results' }))
  expect(screen.queryByRole('alert')).toBeNull()
  await user.click(screen.getByRole('radio', { name: 'Register new samples' }))
  await review(user)
  await user.click(save())
  unmount()
  await act(async () => release(result))
  expect(mockCommit.mock.calls[0]?.[2].aborted).toBe(true)
})

it('treats a malformed commit response as uncertain even without a request ID', async () => {
  mockPreview.mockResolvedValue(preview)
  mockCommit.mockRejectedValue(new Error('Invalid import commit response'))
  const { user } = renderImport()
  await review(user)
  await user.click(save())
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent(/could not be confirmed/)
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
