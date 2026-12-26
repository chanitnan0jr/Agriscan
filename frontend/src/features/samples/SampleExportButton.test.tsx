import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { SampleExportButton } from './SampleExportButton'
import type { SampleFileFormat } from './samplesApi'

function open(format: SampleFileFormat = 'csv', signInAgain = vi.fn(), extra: { disabled?: boolean } = {}) {
  return render(
    <LocaleProvider>
      <SampleExportButton criteria={new URLSearchParams('search=rice')} token="test-token"
        signInAgain={signInAgain} format={format} {...extra} />
    </LocaleProvider>,
  )
}

const labels = { csv: 'Export as CSV', xlsx: 'Export as Excel (XLSX)' }

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it.each([
  [400, 'csv', 'Could not export the samples.'],
  [400, 'xlsx', 'Excel export could not start. Try CSV or narrow the filters.'],
  [401, 'csv', 'Your session has expired. Sign in again to continue.'],
  [403, 'csv', 'You do not have permission to export samples.'],
  [404, 'csv', 'No samples match these filters.'],
  [429, 'csv', 'Could not export the samples.'],
] as const)('reports HTTP %s for %s', async (status, format, message) => {
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ code: 'FAILED' }, { status }))
  const signIn = vi.fn()
  const user = userEvent.setup()
  open(format, signIn)
  await user.click(screen.getByRole('button', { name: labels[format] }))
  expect(await screen.findByRole('alert')).toHaveTextContent(message)
  expect(request).toHaveBeenCalledWith('/api/v1/samples/export?search=rice&format=' + format, expect.objectContaining({
    headers: { Authorization: 'Bearer test-token' }, credentials: 'same-origin',
  }))
  if (status === 401) {
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(signIn).toHaveBeenCalledOnce()
  } else {
    expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument()
  }
})

it('blocks a second action in flight, aborts on unmount, and ignores late completion', async () => {
  let finish: ((value: Response) => void) | undefined
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise((resolve) => { finish = resolve }))
  const create = vi.fn()
  vi.stubGlobal('URL', class extends URL { static createObjectURL = create })
  const view = open()
  const button = screen.getByRole('button', { name: 'Export as CSV' })
  act(() => {
    button.click()
    button.click()
  })
  expect(screen.getByRole('button', { name: 'Exporting…' })).toBeDisabled()
  expect(request).toHaveBeenCalledOnce()
  view.unmount()
  expect(request.mock.calls[0]?.[1]?.signal?.aborted).toBe(true)
  await act(async () => { finish?.(new Response('data', { headers: { 'Content-Type': 'text/csv' } })) })
  expect(create).not.toHaveBeenCalled()
})

it('reports a broken response and releases the previous object URL when starting the download fails', async () => {
  const user = userEvent.setup()
  const create = vi.fn(() => 'blob:export')
  const revoke = vi.fn()
  vi.stubGlobal('URL', class extends URL { static createObjectURL = create; static revokeObjectURL = revoke })
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementationOnce(() => { throw new Error('Download rejected') })
    .mockImplementationOnce(() => undefined)
  const file = () => new Response('data', { headers: { 'Content-Type': 'text/csv' } })
  const transportError = Object.assign(new Error('Connection closed'), { status: 404 })
  vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(transportError).mockImplementation(async () => file())
  open()
  const download = async () => user.click(screen.getByRole('button', { name: 'Export as CSV' }))
  await download()
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not export the samples.')
  expect(create).not.toHaveBeenCalled()
  await download()
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not export the samples.')
  await waitFor(() => expect(revoke).toHaveBeenCalledWith('blob:export'), { timeout: 2000 })
  await download()
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  expect(click.mock.instances[1]).toHaveAttribute('href', 'blob:export')
})

it('offers one primary download, busy while it runs and naming the file once it is saved', async () => {
  let finish: ((value: Response) => void) | undefined
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise((resolve) => { finish = resolve }))
  vi.stubGlobal('URL', class extends URL { static createObjectURL = vi.fn(() => 'blob:x'); static revokeObjectURL = vi.fn() })
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
  const user = userEvent.setup()
  open('xlsx')
  const button = screen.getByRole('button', { name: 'Export as Excel (XLSX)' })
  expect(button).toHaveClass('ws-primary')
  expect(button).toHaveAttribute('aria-busy', 'false')
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
  await user.click(button)
  expect(request).toHaveBeenCalledExactlyOnceWith('/api/v1/samples/export?search=rice&format=xlsx', expect.any(Object))
  expect(screen.getByRole('button', { name: 'Exporting…' })).toHaveAttribute('aria-busy', 'true')
  await act(async () => { finish?.(new Response('data', { headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' } })) })
  expect(screen.getByRole('button', { name: 'Export as Excel (XLSX)' })).toBeEnabled()
  expect(screen.getByRole('status')).toHaveTextContent('File downloaded: samples.xlsx')
})

it('honours the disabled prop without sending a request', async () => {
  const request = vi.spyOn(globalThis, 'fetch')
  open('csv', vi.fn(), { disabled: true })
  const button = screen.getByRole('button', { name: 'Export as CSV' })
  expect(button).toBeDisabled()
  await userEvent.click(button)
  expect(request).not.toHaveBeenCalled()
})

function ExportPanel({ initialFormat = 'csv' }: { initialFormat?: SampleFileFormat }) {
  const [format, setFormat] = useState<SampleFileFormat>(initialFormat)
  const [criteria, setCriteria] = useState(() => new URLSearchParams('search=rice'))
  return (
    <LocaleProvider>
      <fieldset>
        <legend>File format</legend>
        <label><input type="radio" name="export-format" checked={format === 'csv'} onChange={() => setFormat('csv')} />CSV</label>
        <label><input type="radio" name="export-format" checked={format === 'xlsx'} onChange={() => setFormat('xlsx')} />Excel (.xlsx)</label>
      </fieldset>
      <fieldset>
        <legend>Records</legend>
        <label><input type="radio" name="export-scope" checked={criteria.size > 0} onChange={() => setCriteria(new URLSearchParams('search=rice'))} />Current selection</label>
        <label><input type="radio" name="export-scope" checked={criteria.size === 0} onChange={() => setCriteria(new URLSearchParams())} />All samples</label>
      </fieldset>
      <button type="button" onClick={() => setCriteria(new URLSearchParams(criteria))}>Rebuild criteria</button>
      <SampleExportButton criteria={criteria} token="test-token" signInAgain={vi.fn()} format={format} />
    </LocaleProvider>
  )
}

function stubSave() {
  vi.stubGlobal('URL', class extends URL { static createObjectURL = vi.fn(() => 'blob:file'); static revokeObjectURL = vi.fn() })
  return vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
}

it('hides a format error when the format changes and does not bring it back on returning to it', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ code: 'EXPORT_XLSX_LIMIT' }, { status: 400 }))
  const user = userEvent.setup()
  render(<ExportPanel initialFormat="xlsx" />)
  await user.click(screen.getByRole('button', { name: 'Export as Excel (XLSX)' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Excel export could not start. Try CSV or narrow the filters.')

  await user.click(screen.getByRole('radio', { name: 'CSV' }))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Excel (.xlsx)' }))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('clears a saved message when criteria change alone or format changes alone, but not for an equal new criteria object', async () => {
  stubSave()
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('data', {
    headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="rice.csv"' },
  }))
  const user = userEvent.setup()
  render(<ExportPanel />)
  await user.click(screen.getByRole('button', { name: 'Export as CSV' }))
  expect(await screen.findByText('File downloaded: rice.csv')).toBeVisible()

  // A new URLSearchParams object with the same contents is still the same choice.
  await user.click(screen.getByRole('button', { name: 'Rebuild criteria' }))
  expect(screen.getByText('File downloaded: rice.csv')).toBeVisible()

  // Criteria change alone (format stays CSV).
  await user.click(screen.getByRole('radio', { name: 'All samples' }))
  expect(screen.queryByText('File downloaded: rice.csv')).not.toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: 'Current selection' }))
  expect(screen.queryByText('File downloaded: rice.csv')).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Export as CSV' }))
  expect(await screen.findByText('File downloaded: rice.csv')).toBeVisible()

  // Format change alone (criteria stay search=rice).
  await user.click(screen.getByRole('radio', { name: 'Excel (.xlsx)' }))
  expect(screen.queryByText('File downloaded: rice.csv')).not.toBeInTheDocument()
})

it('keeps a running download busy when the choice changes and still shows its failure when it ends', async () => {
  let finish: ((value: Response) => void) | undefined
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise((resolve) => { finish = resolve }))
  const user = userEvent.setup()
  render(<ExportPanel initialFormat="xlsx" />)
  await user.click(screen.getByRole('button', { name: 'Export as Excel (XLSX)' }))
  expect(screen.getByRole('button', { name: 'Exporting…' })).toHaveAttribute('aria-busy', 'true')

  await user.click(screen.getByRole('radio', { name: 'CSV' }))
  await user.click(screen.getByRole('radio', { name: 'All samples' }))
  expect(screen.getByRole('button', { name: 'Exporting…' })).toHaveAttribute('aria-busy', 'true')
  expect(request).toHaveBeenCalledTimes(1)
  expect(request.mock.calls[0]?.[0]).toBe('/api/v1/samples/export?search=rice&format=xlsx')
  expect(request.mock.calls[0]?.[1]?.signal?.aborted).toBe(false)

  await act(async () => { finish?.(Response.json({ code: 'EXPORT_XLSX_LIMIT' }, { status: 400 })) })
  expect(await screen.findByRole('alert')).toHaveTextContent('Excel export could not start. Try CSV or narrow the filters.')
  expect(screen.getByRole('button', { name: 'Export as CSV' })).toHaveAttribute('aria-busy', 'false')

  await user.click(screen.getByRole('radio', { name: 'Current selection' }))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('keeps a running download going when criteria and format change and names the file it saved', async () => {
  const click = stubSave()
  let finish: ((value: Response) => void) | undefined
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise((resolve) => { finish = resolve }))
  const user = userEvent.setup()
  render(<ExportPanel initialFormat="xlsx" />)
  await user.click(screen.getByRole('button', { name: 'Export as Excel (XLSX)' }))

  await user.click(screen.getByRole('radio', { name: 'CSV' }))
  await user.click(screen.getByRole('radio', { name: 'All samples' }))
  expect(screen.getByRole('button', { name: 'Exporting…' })).toBeDisabled()
  expect(request.mock.calls[0]?.[1]?.signal?.aborted).toBe(false)

  await act(async () => {
    finish?.(new Response('data', {
      headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="lab-results.xlsx"' },
    }))
  })
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('File downloaded: lab-results.xlsx'))
  expect(click).toHaveBeenCalledOnce()
  expect(request).toHaveBeenCalledTimes(1)

  await user.click(screen.getByRole('radio', { name: 'Current selection' }))
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
})
