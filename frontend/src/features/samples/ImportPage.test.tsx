import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Outlet, Route, Routes, type InitialEntry } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { ApiError } from '../../shared/api/client'
import { commitImport, previewImport } from './importApi'
import { maxImportBytes } from './importCopy'
import ImportPage from './ImportPage'

vi.mock('./ImportTemplate', () => ({
  ImportTemplate: ({ listQuery }: { listQuery: string | null }) => <span>{listQuery ?? 'template-no-prefill'}</span>,
}))
vi.mock('./importApi', async (importOriginal) => ({
  ...await importOriginal<typeof import('./importApi')>(),
  previewImport: vi.fn(),
  commitImport: vi.fn(),
}))

const file = new File(['sample_id,AFB1\nABC,1\n'], 'batch.csv')
const diagnostics = { failed_rows: [], unmatched_sample_ids: [] }
const preview = {
  ...diagnostics, total_rows: 2, valid_rows: 2, duplicate_sample_ids: [], blank_toxin_cells: 0, ignored_columns: [], preview_token: 'proof',
}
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

afterEach(() => vi.resetAllMocks())

it('requires duplicate policy and saves the original file once, showing the partial result', async () => {
  mockPreview.mockResolvedValue({ ...preview, duplicate_sample_ids: ['A+01'] })
  mockCommit.mockResolvedValue({ ...result, failed_rows: [failure] })
  const { user } = renderImport()
  expect(screen.getByRole('link', { name: 'Back to samples' })).toHaveAttribute('href', '/samples?province=Bangkok&page=2')
  expect(screen.getByRole('link', { name: 'How importing works' })).toHaveAttribute('href', '/guide#import')
  expect(check()).toBeDisabled()
  await review(user)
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
  await user.click(check())
  await screen.findByRole('heading', { name: 'Review import' })
  await user.click(save())
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent('could not be confirmed')
  expect(alert).toHaveTextContent('proxy-7')
  expect(screen.getByRole('heading', { name: 'Import results' })).toHaveFocus()
  expectSteps(3, ['✓', '✓', '✓', '4'], [true, true, true, false])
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
  } else {
    expect(within(alert).queryByRole('button', { name: 'Sign in' })).toBeNull()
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
    expectSteps(2, ['✓', '✓', '3', '4'], [true, true, false, false])
    expect(screen.getByRole('radio', { name: 'Register new samples' })).toBeDisabled()
    confirm.mockReturnValue(true)
    await user.click(screen.getByRole('link', { name: 'Back to samples' }))
    expect(screen.getByRole('heading', { name: 'Samples list' })).toBeVisible()
  } finally {
    confirm.mockRestore()
  }
})

it('retains the confirmed preview, selected policy and blank-cells tick when the server rejects commit for rate limiting', async () => {
  mockPreview.mockResolvedValue({ ...preview, duplicate_sample_ids: ['ABC'], blank_toxin_cells: 3 })
  mockCommit.mockRejectedValueOnce(new ApiError(429, 'RATE_LIMIT_EXCEEDED', '')).mockResolvedValueOnce(result)
  const { user } = renderImport()
  await review(user)
  await user.click(screen.getByRole('checkbox'))
  await user.click(screen.getByRole('radio', { name: 'Skip existing samples' }))
  expect(screen.getByRole('checkbox')).toBeChecked()
  expect(screen.queryByText(/Blank sample details/)).toBeNull()
  await user.click(save())
  expect(screen.getByRole('alert')).toHaveTextContent('service is busy')
  expect(screen.getByRole('radio', { name: 'Skip existing samples' })).toBeChecked()
  expect(screen.getByRole('checkbox')).toBeChecked()
  await user.click(save())
  expect(await screen.findByRole('heading', { name: 'Import results' })).toBeVisible()
  expect(mockPreview).toHaveBeenCalledOnce()
})

it('accepts a dropped file, prevents native drag navigation, and falls back to the base list for invalid criteria', async () => {
  mockPreview.mockRejectedValue(new Error('offline'))
  const { user } = renderImport(true, true, true, { pathname: '/samples/import', search: '?page=-1', state: { fromSamples: true } })
  expect(screen.getByRole('link', { name: 'Back to samples' })).toHaveAttribute('href', '/samples')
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

it('tracks the four-step indicator from file selection through results', async () => {
  mockPreview.mockResolvedValue(preview)
  mockCommit.mockResolvedValue(result)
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

it('reports created, overwritten, updated, and skipped counts with a partial note', async () => {
  mockPreview.mockResolvedValue(preview)
  mockCommit.mockResolvedValue({ created_count: 1, overwritten_count: 2, updated_count: 3, skipped_count: 4, failed_rows: [failure], unmatched_sample_ids: [] })
  const { user } = renderImport()
  await review(user)
  await user.click(save())
  await screen.findByRole('heading', { name: 'Import results' })
  expect(statValue('Created')).toHaveTextContent('1')
  expect(statValue('Overwritten')).toHaveTextContent('2')
  expect(statValue('Updated')).toHaveTextContent('3')
  expect(statValue('Skipped')).toHaveTextContent('4')
  expect(screen.getByText(/Some rows need attention/)).toBeVisible()
  expect(screen.queryByText('No samples were saved.')).toBeNull()
})

it('treats a file that only overwrote rows as written, not empty', async () => {
  mockPreview.mockResolvedValue(preview)
  mockCommit.mockResolvedValue({ created_count: 0, overwritten_count: 3, updated_count: 0, skipped_count: 0, failed_rows: [failure], unmatched_sample_ids: [] })
  const { user } = renderImport()
  await review(user)
  await user.click(save())
  await screen.findByRole('heading', { name: 'Import results' })
  expect(screen.getByText(/Some rows need attention/)).toBeVisible()
  expect(screen.queryByText('No samples were saved.')).toBeNull()
})

it('flags rows needing attention when only sample IDs are missing', async () => {
  mockPreview.mockResolvedValue(preview)
  mockCommit.mockResolvedValue({ created_count: 1, overwritten_count: 0, updated_count: 0, skipped_count: 0, failed_rows: [], unmatched_sample_ids: ['MISSING'] })
  const { user } = renderImport()
  await review(user)
  await user.click(save())
  await screen.findByRole('heading', { name: 'Import results' })
  expect(screen.getByText(/Some rows need attention/)).toBeVisible()
})

it('shows no partial note when every row was written cleanly', async () => {
  mockPreview.mockResolvedValue(preview)
  mockCommit.mockResolvedValue({ created_count: 1, overwritten_count: 0, updated_count: 0, skipped_count: 0, failed_rows: [], unmatched_sample_ids: [] })
  const { user } = renderImport()
  await review(user)
  await user.click(save())
  await screen.findByRole('heading', { name: 'Import results' })
  expect(screen.queryByText(/Some rows need attention/)).toBeNull()
  expect(screen.queryByText('No samples were saved.')).toBeNull()
})

it('reports no writes and suppresses the partial note when nothing was saved', async () => {
  mockPreview.mockResolvedValue(preview)
  mockCommit.mockResolvedValue({
    created_count: 0, overwritten_count: 0, updated_count: 0, skipped_count: 0,
    failed_rows: [{ ...failure, row_number: 9, sample_id: 'X-9', code: 'INVALID_DATE', import_error: 'Date not valid' }],
    unmatched_sample_ids: [],
  })
  const { user } = renderImport()
  await review(user)
  await user.click(save())
  await screen.findByRole('heading', { name: 'Import results' })
  expect(screen.getByText('No samples were saved.')).toBeVisible()
  expect(screen.queryByText(/Some rows need attention/)).toBeNull()
})

it('mentions changed Sample IDs only when a duplicate-confirmation row is present', async () => {
  mockPreview.mockResolvedValue(preview)
  mockCommit.mockResolvedValue({
    created_count: 1, overwritten_count: 0, updated_count: 0, skipped_count: 0,
    failed_rows: [failure, { ...failure, row_number: 9, sample_id: 'X-9', code: 'INVALID_DATE', import_error: 'Date not valid' }],
    unmatched_sample_ids: [],
  })
  const { user } = renderImport()
  await review(user)
  await user.click(save())
  await screen.findByRole('heading', { name: 'Import results' })
  expect(screen.getByText(/Some Sample IDs changed/)).toBeVisible()
})

it('does not mention changed Sample IDs when no confirmation row failed', async () => {
  mockPreview.mockResolvedValue(preview)
  mockCommit.mockResolvedValue({
    created_count: 1, overwritten_count: 0, updated_count: 0, skipped_count: 0,
    failed_rows: [{ ...failure, row_number: 9, sample_id: 'X-9', code: 'INVALID_DATE', import_error: 'Date not valid' }],
    unmatched_sample_ids: [],
  })
  const { user } = renderImport()
  await review(user)
  await user.click(save())
  await screen.findByRole('heading', { name: 'Import results' })
  expect(screen.queryByText(/Some Sample IDs changed/)).toBeNull()
})

it('switches import mode and reflects the choice in radios and help text', async () => {
  const { user } = renderImport()
  expect(screen.getByRole('radio', { name: 'Register new samples' })).toBeChecked()
  expect(screen.getByRole('radio', { name: 'Update lab results' })).not.toBeChecked()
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

it('omits the server detail for operational failures', async () => {
  mockPreview.mockRejectedValue(new ApiError(429, 'RATE_LIMIT_EXCEEDED', 'API detail', 'req'))
  const { user } = renderImport()
  await user.upload(picker(), file)
  await user.click(check())
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent('service is busy')
  expect(alert).not.toHaveTextContent('API detail')
})

it('forwards the previous list filter to the template only for list-returned visits', () => {
  renderImport(true, true, true, { pathname: '/samples/import', search: '?province=Bangkok', state: { fromSamples: true } })
  expect(screen.getByText('province=Bangkok')).toBeVisible()
  expect(screen.queryByText('template-no-prefill')).toBeNull()
})

it('does not forward a list filter for direct visits', () => {
  renderImport(true, true, true, { pathname: '/samples/import', search: '?province=Bangkok', state: { fromSamples: false } })
  expect(screen.getByText('template-no-prefill')).toBeVisible()
})

it('omits the list filter for accounts that cannot view the sample list', () => {
  renderImport(true, true, false, { pathname: '/samples/import', search: '?province=Bangkok', state: { fromSamples: true } })
  expect(screen.getByText('template-no-prefill')).toBeVisible()
})

it('removes the beforeunload guard once the committing state ends', async () => {
  mockPreview.mockResolvedValue(preview)
  mockCommit.mockImplementation(() => new Promise(() => {}))
  const { user, unmount } = renderImport()
  await review(user)
  await user.click(save())
  expect(screen.getByText('Saving…')).toBeVisible()
  unmount()
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  expect(event.defaultPrevented).toBe(false)
})

it('does not block navigation before a commit starts', () => {
  renderImport()
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  expect(event.defaultPrevented).toBe(false)
})

it('auto-selects the skip policy for a file without duplicates', async () => {
  mockPreview.mockResolvedValue(preview)
  mockCommit.mockResolvedValue(result)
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
  expect(screen.queryByText('If a toxin you tested is listed here, check how its column name is spelled and that it has only one column.')).toBeNull()

  await user.upload(picker(), file)
  await user.click(check())
  const list = await screen.findByRole('list', { name: 'Columns with values that will not be imported' })
  expect(within(list).getAllByRole('listitem').map(item => item.textContent)).toEqual(['AFB2x', 'comment'])
  expect(screen.getByText('Columns with values that will not be imported (2)')).toBeVisible()
  expect(screen.getByText('If a toxin you tested is listed here, check how its column name is spelled and that it has only one column.')).toBeVisible()
  expect(screen.queryByRole('checkbox')).toBeNull()
})

it('gates saving on the blank-cells checkbox with the exact title, note and formatted count, operable by keyboard', async () => {
  mockPreview.mockResolvedValue({ ...preview, blank_toxin_cells: 1234 })
  mockCommit.mockResolvedValue(result)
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
  mockCommit.mockResolvedValue(result)
  const { user } = renderImport(false, true)
  await review(user)
  await user.click(screen.getByRole('checkbox'))
  expect(save()).toBeEnabled()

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
  expect(screen.getByText('หากมีสารพิษที่ตรวจอยู่ในรายการนี้ ให้ตรวจตัวสะกดของชื่อคอลัมน์ และดูว่าสารนั้นมีเพียงคอลัมน์เดียว')).toBeVisible()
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
