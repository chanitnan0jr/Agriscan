import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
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
