import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { createQueryClient } from '../../shared/api/queryClient'
import { LocaleContext } from '../../shared/i18n/locale'
import type { AuditEntry } from './auditApi'
import { AuditList } from './AuditList'

const entry = (id: number, action = 'auth.sign_out'): AuditEntry => ({
  id, created_at: '2026-01-02T03:04:05Z', action, group: 'sign_in', resource_type: 'user', resource_id: '1', resource_exists: true,
  actor: { id: 1, name: 'Admin', email: 'a@lab.example' }, target: null, metadata: { note: 'x' },
})
const page = (data: AuditEntry[], next_before: number | null) => Response.json({ data, next_before })

function open(query = '') {
  const onSignIn = vi.fn()
  const onCleared = vi.fn()
  render(
    <MemoryRouter>
      <LocaleContext value={{ locale: 'en', setLocale: () => undefined }}>
        <QueryClientProvider client={createQueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <AuditList query={query} token="token" onSignIn={onSignIn} onCleared={onCleared} />
        </QueryClientProvider>
      </LocaleContext>
    </MemoryRouter>,
  )
  return { onSignIn, onCleared }
}

const older = () => screen.getByRole('button', { name: 'Load older' })

afterEach(() => vi.restoreAllMocks())

it.each([['', 'No activity has been recorded yet.', 0], ['group=export', 'No activity matches these filters.', 1]])(
  'says what an empty result means for "%s"', async (query, message, links) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(page([], null))
    open(query)
    expect(screen.getByRole('status')).toHaveTextContent('Loading activity…')
    expect(await screen.findByText(message)).toBeVisible()
    expect(screen.queryAllByRole('link', { name: 'Clear filters' })).toHaveLength(links)
  })

it('adds older entries below, moves focus to the first of them and says when there are no more', async () => {
  const request = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(page([entry(9), entry(8)], 8))
    .mockResolvedValueOnce(page([entry(7, 'account.password_change')], 7))
    .mockResolvedValueOnce(page([entry(6, 'account.google_linked')], null))
  open('group=sign_in')
  await userEvent.click(await screen.findByRole('button', { name: 'Load older' }))
  expect(await screen.findByText('1 older entries added.')).toBeVisible()
  expect(request).toHaveBeenLastCalledWith('/api/v1/audit-logs?group=sign_in&before=8', expect.anything())
  expect(screen.getAllByRole('rowheader')).toHaveLength(3)
  await waitFor(() => expect(screen.getByRole('button', { name: /Changed their password/ })).toHaveFocus())
  await userEvent.click(older())
  expect(await screen.findByText('1 older entries added. There is nothing older.')).toBeVisible()
  await waitFor(() => expect(screen.getByRole('button', { name: /Linked a Google account/ })).toHaveFocus())
  expect(screen.queryByRole('button', { name: 'Load older' })).not.toBeInTheDocument()
})

it('focuses the end note when nothing older came', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(page([entry(9)], 9)).mockResolvedValueOnce(page([], null))
  open()
  await userEvent.click(await screen.findByRole('button', { name: 'Load older' }))
  const note = await screen.findByText('There is nothing older.')
  await waitFor(() => expect(note).toHaveFocus())
})

it('asks once while older entries are on the way', async () => {
  let answer: (response: Response) => void = () => undefined
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(page([entry(9)], 9))
    .mockImplementation(() => new Promise((resolve) => { answer = resolve }))
  open()
  await userEvent.click(await screen.findByRole('button', { name: 'Load older' }))
  const busy = await screen.findByRole('button', { name: 'Loading older entries…' })
  expect(busy).toHaveAttribute('aria-busy', 'true')
  await userEvent.click(busy)
  expect(request).toHaveBeenCalledTimes(2)
  answer(page([], null))
  expect(await screen.findByText('There is nothing older.')).toBeVisible()
})

it('keeps the rows when loading older fails, and tries again', async () => {
  vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(page([entry(9)], 9))
    .mockResolvedValueOnce(Response.json({ code: 'RATE_LIMITED', request_id: 'req-3' }, { status: 429 }))
    .mockResolvedValueOnce(page([entry(8)], null))
  open()
  await userEvent.click(await screen.findByRole('button', { name: 'Load older' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Too many requests.')
  expect(screen.getByRole('alert')).toHaveTextContent('req-3')
  expect(screen.getAllByRole('rowheader')).toHaveLength(1)
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await waitFor(() => expect(screen.getAllByRole('rowheader')).toHaveLength(2))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('offers a retry when the first page fails, and sign-in when the session ended', async () => {
  vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ request_id: 'req-1' }, { status: 500 }))
    .mockResolvedValueOnce(page([entry(9)], 9))
    .mockResolvedValue(Response.json({ code: 'INVALID_TOKEN' }, { status: 401 }))
  const { onSignIn } = open()
  expect(await screen.findByRole('alert')).toHaveTextContent('req-1')
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Load older' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }))
  expect(onSignIn).toHaveBeenCalledOnce()
})

it('offers sign-in when the first page finds the session ended', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({}, { status: 401 }))
  const { onSignIn } = open()
  await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }))
  expect(onSignIn).toHaveBeenCalledOnce()
})

it('links to /audit and calls onCleared on a click from the empty result, but not on a click that opens elsewhere', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(page([], null))
  const { onCleared } = open('group=sign_in')
  const link = await screen.findByRole('link', { name: 'Clear filters' })
  expect(link).toHaveAttribute('href', '/audit')
  expect(link).toHaveClass('ws-control')
  link.addEventListener('click', (event) => event.preventDefault(), { once: true }) // jsdom cannot open a tab
  fireEvent.click(link, { metaKey: true })
  expect(onCleared).not.toHaveBeenCalled()
  fireEvent.click(link)
  expect(onCleared).toHaveBeenCalledOnce()
})

it('focuses the time of the first older row when that row has nothing to open', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(page([entry(9)], 9))
    .mockResolvedValueOnce(page([{ ...entry(8), metadata: {} }], null))
  open()
  await userEvent.click(await screen.findByRole('button', { name: 'Load older' }))
  await waitFor(() => expect(screen.getAllByRole('rowheader')[1]).toHaveFocus())
})
