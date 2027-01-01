import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import { SampleDeleteButton } from './SampleDeleteButton'
import { SampleNotice } from './SampleNotice'

function open({ locale = 'en', onSignIn = vi.fn() }: { locale?: Locale; onSignIn?: () => void } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const invalidate = vi.spyOn(client, 'invalidateQueries')
  render(
    <MemoryRouter initialEntries={['/samples/detail']}>
      <LocaleContext value={{ locale, setLocale: () => undefined }}>
        <QueryClientProvider client={client}>
          <Routes>
            <Route path="/samples/detail" element={<><Link to="/guide">Guide</Link><SampleDeleteButton id="A/B+1" token="access" criteria={new URLSearchParams('province=Bangkok')} onSignIn={onSignIn} /></>} />
            <Route path="/samples" element={<><p>sample list</p><SampleNotice /></>} />
            <Route path="/guide" element={<p>guide</p>} />
          </Routes>
        </QueryClientProvider>
      </LocaleContext>
    </MemoryRouter>,
  )
  return { invalidate, onSignIn }
}

afterEach(() => vi.restoreAllMocks())

it('asks first, naming the sample, and does nothing when cancelled', async () => {
  const user = userEvent.setup()
  const request = vi.spyOn(globalThis, 'fetch')
  open()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Delete' }))
  const dialog = screen.getByRole('dialog', { name: 'Delete this sample?' })
  expect(dialog).toHaveAccessibleDescription(/Sample A\/B\+1 and all of its mycotoxin results will be permanently deleted/)
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(request).not.toHaveBeenCalled()
})

it('closes the confirmation with Escape', async () => {
  const user = userEvent.setup()
  open()
  await user.click(screen.getByRole('button', { name: 'Delete' }))
  fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('deletes through the encoded path, marks caches stale, and returns to the filtered list with a notice', async () => {
  const user = userEvent.setup()
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 204 }))
  const { invalidate } = open()
  await user.click(screen.getByRole('button', { name: 'Delete' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete sample' }))
  expect(await screen.findByText('sample list')).toBeVisible()
  expect(screen.getByRole('status')).toHaveTextContent('Sample A/B+1 was deleted.')
  expect(request).toHaveBeenCalledWith('/api/v1/samples/A%2FB%2B1', expect.objectContaining({ method: 'DELETE' }))
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['sample-list'], refetchType: 'none' })
})

it('shows progress while deleting and blocks Escape', async () => {
  const user = userEvent.setup()
  let release: (response: Response) => void = () => undefined
  vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise<Response>((resolve) => { release = resolve }))
  open()
  await user.click(screen.getByRole('button', { name: 'Delete' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete sample' }))
  expect(await screen.findByRole('button', { name: 'Deleting…' })).toBeDisabled()
  fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))
  expect(screen.getByRole('dialog')).toBeVisible()
  release(new Response(null, { status: 204 }))
  expect(await screen.findByText('sample list')).toBeVisible()
})

it.each([
  [403, 'Only administrators can delete samples.'], [404, 'This sample was already deleted.'], [500, 'Could not delete the sample. Try again.'],
])('keeps the dialog open with a message for HTTP %i, and clears it on the next attempt', async (status, message) => {
  const user = userEvent.setup()
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ code: 'X' }, { status }))
  open()
  await user.click(screen.getByRole('button', { name: 'Delete' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete sample' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(message)
  expect(screen.getByRole('dialog')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  await user.click(screen.getByRole('button', { name: 'Delete' }))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('closes the dialog and reopens sign-in when the session has expired', async () => {
  const user = userEvent.setup()
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ code: 'INVALID_TOKEN' }, { status: 401 }))
  const { onSignIn } = open()
  await user.click(screen.getByRole('button', { name: 'Delete' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete sample' }))
  await vi.waitFor(() => expect(onSignIn).toHaveBeenCalledOnce())
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('does not open the list when delete finishes after the person has left the page', async () => {
  const user = userEvent.setup()
  let release: (response: Response) => void = () => undefined
  vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise<Response>((resolve) => { release = resolve }))
  const { invalidate } = open()
  await user.click(screen.getByRole('button', { name: 'Delete' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete sample' }))
  expect(await screen.findByRole('button', { name: 'Deleting…' })).toBeDisabled()
  await user.click(screen.getByRole('link', { name: 'Guide' }))
  expect(screen.getByText('guide')).toBeVisible()
  release(new Response(null, { status: 204 }))
  await vi.waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ['sample-list'], refetchType: 'none' }))
  expect(screen.getByText('guide')).toBeVisible()
  expect(screen.queryByText('sample list')).not.toBeInTheDocument()
})

it('is available in Thai', async () => {
  const user = userEvent.setup()
  open({ locale: 'th' })
  await user.click(screen.getByRole('button', { name: 'ลบ' }))
  expect(screen.getByRole('dialog', { name: 'ลบตัวอย่างนี้หรือไม่' })).toHaveAccessibleDescription(/ตัวอย่าง A\/B\+1/)
})
