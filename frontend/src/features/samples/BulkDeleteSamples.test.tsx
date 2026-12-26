import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, useLocation, useNavigate } from 'react-router'
import { afterEach, beforeEach, expect, it, vi, type MockInstance } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { useLocale } from '../../shared/i18n/locale'
import {
  BulkDeleteHeadCell, BulkDeleteNotice, BulkDeleteProvider, BulkDeleteRowCell, BulkDeleteTools,
} from './BulkDeleteSamples'

function asInput(element: HTMLElement): HTMLInputElement {
  if (!(element instanceof HTMLInputElement)) throw new Error('Expected an input')
  return element
}

function deleteCalls(fetchMock: MockInstance<typeof fetch>) {
  return fetchMock.mock.calls.filter(([path]) => path === '/api/v1/sample-deletions')
}

const noop = () => undefined

function SwitchLanguage() {
  const { locale, setLocale } = useLocale()
  return (
    <button type="button" onClick={() => setLocale(locale === 'en' ? 'th' : 'en')}>
      switch language
    </button>
  )
}

type FixtureProps = {
  readonly rowIds: readonly string[]
  readonly updating?: boolean
  readonly withHead?: boolean
  readonly onSignIn?: () => void
}

function ScreenFixture({ rowIds, updating = false, withHead = rowIds.length > 0, onSignIn = noop }: FixtureProps) {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  return (
    <div>
      <nav className="ws-tabs" aria-label="Status">
        <Link to="/samples?status=completed">Completed tab</Link>
      </nav>
      <BulkDeleteProvider token="tok" updating={updating} rowIds={rowIds} onSignIn={onSignIn}>
        <BulkDeleteTools><p>Showing all</p></BulkDeleteTools>
        <table>
          <thead><tr>{withHead && <BulkDeleteHeadCell />}<th scope="col">Sample ID</th></tr></thead>
          <tbody>
            {rowIds.map((id) => <tr key={id}><BulkDeleteRowCell id={id} /><td>{id}</td></tr>)}
          </tbody>
        </table>
        <BulkDeleteNotice />
      </BulkDeleteProvider>
      <button type="button" onClick={() => { void navigate(-1) }}>browser back</button>
      <button type="button" onClick={() => { void navigate(1) }}>Forward</button>
      <Link to="/samples?page=2">page link</Link>
      <Link to="/samples?page_size=50">size link</Link>
      <Link to="/samples?province=Bangkok">filter link</Link>
      <Link to="/samples?status=completed">tab link</Link>
      <Link to="/samples?sort=sample_id_asc">sort link</Link>
      <output data-testid="address">{pathname + search}</output>
      <SwitchLanguage />
    </div>
  )
}

function tree(props: FixtureProps, initialEntries: string[], client: QueryClient) {
  return (
    <LocaleProvider>
      <MemoryRouter initialEntries={initialEntries} initialIndex={initialEntries.length - 1}>
        <QueryClientProvider client={client}><ScreenFixture {...props} /></QueryClientProvider>
      </MemoryRouter>
    </LocaleProvider>
  )
}

function open(options: Partial<FixtureProps> & { initialEntries?: string[]; locale?: 'en' | 'th'; client?: QueryClient } = {}) {
  const props: FixtureProps = {
    rowIds: options.rowIds ?? ['A-1', 'A-2', 'A-3'],
    ...(options.updating === undefined ? {} : { updating: options.updating }),
    ...(options.onSignIn === undefined ? {} : { onSignIn: options.onSignIn }),
  }
  const client = options.client ?? new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  localStorage.setItem('agriscan-locale', options.locale ?? 'en')
  const view = render(tree(props, options.initialEntries ?? ['/samples'], client))
  return {
    ...view,
    client,
    update: (next: Partial<FixtureProps>) => view.rerender(tree({ ...props, ...next }, options.initialEntries ?? ['/samples'], client)),
  }
}

function headBox() {
  return asInput(screen.getByRole('checkbox', { name: 'Select all on this page' }))
}

function rowBox(id: string) {
  return asInput(screen.getByRole('checkbox', { name: `Select ${id}` }))
}

function thaiHeadBox() {
  return asInput(screen.getByRole('checkbox', { name: 'เลือกทั้งหมดในหน้านี้' }))
}

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

it('offers named row boxes and a head box with checked, unchecked and indeterminate states, plus a polite count bar', async () => {
  const user = userEvent.setup()
  open({ rowIds: ['A-1', 'A-2', 'A-3'] })
  expect(headBox()).not.toBeChecked()
  expect(headBox().indeterminate).toBe(false)
  expect(screen.getAllByRole('checkbox')).toHaveLength(4)
  expect(screen.queryByRole('button', { name: 'Delete selected' })).not.toBeInTheDocument()
  expect(screen.getByText('Showing all')).toBeVisible()
  // The live region is there before the first count, or a screen reader would not read it.
  const live = screen.getByText('', { selector: '[aria-live="polite"]' })

  await user.click(rowBox('A-1'))
  expect(rowBox('A-1')).toBeChecked()
  expect(headBox()).not.toBeChecked()
  expect(headBox().indeterminate).toBe(true)
  expect(live).toHaveTextContent('1 selected')
  expect(screen.getByText('Showing all')).not.toBeVisible()
  expect(screen.getByRole('button', { name: 'Delete selected' })).toBeVisible()

  await user.click(headBox())
  expect(rowBox('A-2')).toBeChecked()
  expect(rowBox('A-3')).toBeChecked()
  expect(headBox()).toBeChecked()
  expect(headBox().indeterminate).toBe(false)
  expect(screen.getByText('3 selected')).toBeVisible()

  await user.click(headBox())
  expect(rowBox('A-1')).not.toBeChecked()
  expect(headBox().indeterminate).toBe(false)
  expect(screen.queryByRole('button', { name: 'Delete selected' })).not.toBeInTheDocument()

  await user.click(rowBox('A-2'))
  await user.click(rowBox('A-3'))
  expect(screen.getByText('2 selected')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Clear selection' }))
  expect(rowBox('A-2')).not.toBeChecked()
  expect(rowBox('A-3')).not.toBeChecked()
  expect(screen.queryByRole('button', { name: 'Clear selection' })).not.toBeInTheDocument()

  // Unchecking one of two keeps the other; unchecking the last one empties the choice.
  await user.click(rowBox('A-2'))
  await user.click(rowBox('A-3'))
  await user.click(rowBox('A-3'))
  expect(rowBox('A-3')).not.toBeChecked()
  expect(rowBox('A-2')).toBeChecked()
  expect(screen.getByText('1 selected')).toBeVisible()
  await user.click(rowBox('A-2'))
  expect(rowBox('A-2')).not.toBeChecked()
  expect(screen.queryByRole('button', { name: 'Delete selected' })).not.toBeInTheDocument()
})

it('throws clearly when a bulk-delete piece is used without its provider', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  expect(() => render(<BulkDeleteTools>{null}</BulkDeleteTools>)).toThrow(/BulkDeleteProvider/)
  expect(() => render(<BulkDeleteHeadCell />)).toThrow(/BulkDeleteProvider/)
  expect(() => render(<BulkDeleteRowCell id="A-1" />)).toThrow(/BulkDeleteProvider/)
  expect(() => render(<BulkDeleteNotice />)).toThrow(/BulkDeleteProvider/)
})

it.each([
  ['page link', '?page=2'],
  ['size link', '?page_size=50'],
  ['filter link', '?province=Bangkok'],
  ['tab link', '?status=completed'],
  ['sort link', '?sort=sample_id_asc'],
])('empties the choice on %s and never brings it back on Back', async (linkName, expectedSearch) => {
  const user = userEvent.setup()
  open({ rowIds: ['A-1', 'A-2'] })
  await user.click(rowBox('A-1'))
  expect(screen.getByText('1 selected')).toBeVisible()
  await user.click(screen.getByRole('link', { name: linkName }))
  await waitFor(() => expect(screen.getByTestId('address')).toHaveTextContent(`/samples${expectedSearch}`))
  expect(rowBox('A-1')).not.toBeChecked()
  expect(screen.queryByRole('button', { name: 'Delete selected' })).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'browser back' }))
  await waitFor(() => expect(screen.getByTestId('address')).toHaveTextContent('/samples'))
  expect(rowBox('A-1')).not.toBeChecked()
  expect(screen.queryByRole('button', { name: 'Delete selected' })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Forward' }))
  await waitFor(() => expect(screen.getByTestId('address')).toHaveTextContent(`/samples${expectedSearch}`))
  expect(rowBox('A-1')).not.toBeChecked()
})

it('makes boxes do nothing while updating with old rows still visible', async () => {
  const user = userEvent.setup()
  const { update } = open({ rowIds: ['A-1', 'A-2'], updating: true })
  expect(rowBox('A-1')).toBeDisabled()
  expect(rowBox('A-2')).toBeDisabled()
  expect(headBox()).toBeDisabled()
  await user.click(rowBox('A-1'))
  await user.click(headBox())
  expect(rowBox('A-1')).not.toBeChecked()
  expect(rowBox('A-2')).not.toBeChecked()

  update({ updating: false })
  await user.click(rowBox('A-1'))
  expect(rowBox('A-1')).toBeChecked()
})

it('drops a chosen row that leaves the list after a refetch and never brings it back when it returns', async () => {
  const user = userEvent.setup()
  const { update } = open({ rowIds: ['A-1', 'A-2'] })
  await user.click(rowBox('A-1'))
  await user.click(rowBox('A-2'))
  expect(screen.getByText('2 selected')).toBeVisible()

  update({ rowIds: ['A-2'] })
  expect(screen.getByText('1 selected')).toBeVisible()
  expect(rowBox('A-2')).toBeChecked()
  expect(headBox()).toBeChecked()
  expect(headBox().indeterminate).toBe(false)

  update({ rowIds: [] })
  expect(screen.queryByRole('button', { name: 'Delete selected' })).not.toBeInTheDocument()
  update({ rowIds: ['A-1', 'A-2'] })
  expect(rowBox('A-1')).not.toBeChecked()
  expect(rowBox('A-2')).not.toBeChecked()
})

it('opens a labelled dialog naming the count and every ID outside the description, and keeps the choice after Cancel and Escape', async () => {
  const user = userEvent.setup()
  open({ rowIds: ['A-1', 'A-2'] })
  await user.click(rowBox('A-1'))
  await user.click(rowBox('A-2'))
  const opener = screen.getByRole('button', { name: 'Delete selected' })
  await user.click(opener)

  const dialog = screen.getByRole('dialog', { name: 'Delete 2 samples?' })
  expect(dialog).toHaveAccessibleDescription(
    '2 samples will be permanently deleted along with their mycotoxin results and the history of steps. This cannot be undone.',
  )
  const list = within(dialog).getByRole('list', { name: 'Chosen sample IDs' })
  expect(list).toHaveAttribute('tabindex', '0')
  expect(within(list).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['A-1', 'A-2'])
  expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus()

  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(rowBox('A-1')).toBeChecked()
  expect(rowBox('A-2')).toBeChecked()

  await user.click(opener)
  expect(screen.getByRole('dialog', { name: 'Delete 2 samples?' })).toBeVisible()
  fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(rowBox('A-1')).toBeChecked()
})

it('lists 100 IDs of 64 characters without reading them as the description', async () => {
  const user = userEvent.setup()
  const ids = Array.from({ length: 100 }, (_, index) => `S${String(index + 1).padStart(3, '0')}${'x'.repeat(60)}`)
  expect(ids[0]).toHaveLength(64)
  open({ rowIds: ids })
  await user.click(headBox())
  expect(screen.getByText('100 selected')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Delete selected' }))
  const dialog = screen.getByRole('dialog', { name: 'Delete 100 samples?' })
  const list = within(dialog).getByRole('list', { name: 'Chosen sample IDs' })
  const items = within(list).getAllByRole('listitem').map((item) => item.textContent)
  expect(items).toEqual(ids)
  expect(dialog).toHaveAccessibleDescription(
    '100 samples will be permanently deleted along with their mycotoxin results and the history of steps. This cannot be undone.',
  )
})

it('deletes selected samples once, refetches active queries, announces how many in a status and focuses it, retranslated on locale switch', async () => {
  const user = userEvent.setup()
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 204 }))
  const { client } = open({ rowIds: ['A-1', 'A-2'] })
  const invalidate = vi.spyOn(client, 'invalidateQueries')
  // Another request on its way, such as an import, holds nothing up.
  void client.getMutationCache().build(client, { mutationFn: () => new Promise(() => {}) }).execute(undefined)

  await user.click(rowBox('A-1'))
  await user.click(rowBox('A-2'))
  await user.click(screen.getByRole('button', { name: 'Delete selected' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete selected' }))

  const notice = await screen.findByText('2 samples were deleted.')
  expect(notice.tagName).toBe('OUTPUT')
  expect(notice).toHaveClass('ws-notice')
  expect(notice).toHaveAttribute('tabindex', '-1')
  await waitFor(() => expect(notice).toHaveFocus())
  expect(document.activeElement).not.toBe(document.body)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Delete selected' })).not.toBeInTheDocument()
  expect(rowBox('A-1')).not.toBeChecked()

  expect(deleteCalls(fetchMock)).toHaveLength(1)
  const [path, init] = deleteCalls(fetchMock)[0] ?? []
  expect(path).toBe('/api/v1/sample-deletions')
  expect(init).toMatchObject({ method: 'POST' })
  expect(init?.body).toBe(JSON.stringify({ sample_ids: ['A-1', 'A-2'] }))
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['sample-list'], refetchType: 'active' })

  const languageButton = screen.getByRole('button', { name: 'switch language' })
  await user.click(languageButton)
  expect(await screen.findByText('ลบตัวอย่าง 2 รายการแล้ว')).toBeVisible()
  expect(languageButton).toHaveFocus()
  expect(asInput(screen.getByRole('checkbox', { name: 'เลือก A-2' }))).not.toBeChecked()

  // Deleting one sample next says the singular and focuses the new notice.
  await user.click(screen.getByRole('checkbox', { name: 'เลือก A-2' }))
  await user.click(screen.getByRole('button', { name: 'ลบที่เลือก' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'ลบที่เลือก' }))
  const oneNotice = await screen.findByText('ลบตัวอย่าง 1 รายการแล้ว')
  await waitFor(() => expect(oneNotice).toHaveFocus())
  expect(deleteCalls(fetchMock)).toHaveLength(2)
})

it('sends one request on repeated presses and ignores Escape and Cancel while deleting', async () => {
  const user = userEvent.setup()
  let release: (response: Response) => void = () => undefined
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise<Response>((resolve) => { release = resolve }))
  open({ rowIds: ['A-1', 'A-2'] })
  await user.click(rowBox('A-1'))
  await user.click(screen.getByRole('button', { name: 'Delete selected' }))
  const dialog = screen.getByRole('dialog')
  const press = within(dialog).getByRole('button', { name: 'Delete selected' })
  act(() => {
    press.click()
    press.click()
  })

  const busy = await within(dialog).findByRole('button', { name: 'Deleting…' })
  expect(busy).toBeDisabled()
  expect(busy).toHaveAttribute('aria-busy', 'true')
  const cancel = within(dialog).getByRole('button', { name: 'Cancel' })
  expect(cancel).toBeDisabled()
  await user.click(busy)
  await user.click(cancel)
  fireEvent(dialog, new Event('cancel', { cancelable: true }))
  expect(screen.getByRole('dialog')).toBeVisible()
  expect(deleteCalls(fetchMock)).toHaveLength(1)

  release(new Response(null, { status: 204 }))
  const oneEn = await screen.findByText('1 sample was deleted.')
  await waitFor(() => expect(oneEn).toHaveFocus())
  expect(deleteCalls(fetchMock)).toHaveLength(1)
})

it('closes the dialog and calls onSignIn on 401 as SampleDeleteButton does', async () => {
  const user = userEvent.setup()
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ code: 'UNAUTHORIZED' }, { status: 401 }))
  const onSignIn = vi.fn()
  open({ rowIds: ['A-1'], onSignIn })
  await user.click(rowBox('A-1'))
  await user.click(screen.getByRole('button', { name: 'Delete selected' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete selected' }))
  await waitFor(() => expect(onSignIn).toHaveBeenCalledOnce())
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it.each([
  [403, 'Only administrators can delete samples.'],
  [400, 'Nothing was deleted. Choose fewer samples and try again.'],
  [500, 'Could not delete the samples. Try again.'],
])('keeps the dialog open and the choice on HTTP %i with its message, then retries cleanly', async (status, message) => {
  const user = userEvent.setup()
  const fetchMock = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ code: `HTTP_${status}` }, { status }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
  const { client } = open({ rowIds: ['A-1', 'A-2'] })
  const invalidate = vi.spyOn(client, 'invalidateQueries')
  await user.click(rowBox('A-1'))
  await user.click(rowBox('A-2'))
  await user.click(screen.getByRole('button', { name: 'Delete selected' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete selected' }))

  expect(await screen.findByRole('alert')).toHaveTextContent(message)
  // The answer may have been lost after the samples were: the list shows what is there.
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['sample-list'], refetchType: 'active' })
  expect(screen.getByRole('dialog')).toBeVisible()
  expect(rowBox('A-1')).toBeChecked()
  expect(rowBox('A-2')).toBeChecked()

  // Next press clears the old alert and sends the still-chosen IDs.
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete selected' }))
  await screen.findByText('2 samples were deleted.')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(deleteCalls(fetchMock)).toHaveLength(2)
})

it('treats a 404 without sample_ids NOT_FOUND entries and a network rejection as nothing deleted, and supports Thai failures', async () => {
  const user = userEvent.setup()
  vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ code: 'RESOURCE_NOT_FOUND', errors: [{ field: 'other', code: 'NOT_FOUND', message: 'Z' }] }, { status: 404 }))
    .mockRejectedValueOnce(new TypeError('offline'))
  const first = open({ rowIds: ['A-1'], locale: 'th' })
  await user.click(screen.getByRole('checkbox', { name: 'เลือก A-1' }))
  await user.click(screen.getByRole('button', { name: 'ลบที่เลือก' }))
  expect(screen.getByRole('dialog', { name: 'ลบตัวอย่าง 1 รายการหรือไม่' })).toHaveAccessibleDescription(
    'ตัวอย่าง 1 รายการและผลตรวจสารพิษพร้อมประวัติขั้นตอนจะถูกลบถาวร ไม่สามารถย้อนกลับได้',
  )
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'ลบที่เลือก' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('ลบตัวอย่างไม่สำเร็จ ลองอีกครั้ง')
  expect(screen.getByRole('button', { name: 'ยกเลิก' })).toBeVisible()

  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'ลบที่เลือก' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('ลบตัวอย่างไม่สำเร็จ ลองอีกครั้ง')
  first.unmount()
})

it('on partial 404 names the gone IDs, refetches, drops only those and deletes the rest on a second press', async () => {
  const user = userEvent.setup()
  const fetchMock = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({
      code: 'RESOURCE_NOT_FOUND',
      errors: [
        { field: 'sample_ids', code: 'NOT_FOUND', message: 'A-2' },
        { field: 'sample_ids', code: 'NOT_FOUND', message: 'A-4' },
        { field: 'sample_ids', code: 'OTHER', message: 'NOISE-CODE' },
        { field: 'body', code: 'NOT_FOUND', message: 'NOISE-FIELD' },
      ],
    }, { status: 404 }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
  const { client } = open({ rowIds: ['A-1', 'A-2', 'A-3', 'A-4'] })
  const invalidate = vi.spyOn(client, 'invalidateQueries')

  await user.click(headBox())
  expect(screen.getByText('4 selected')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Delete selected' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete selected' }))

  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent(/^Nothing was deleted, because some samples no longer exist\. Press again to delete the others\. Gone: A-2, A-4$/)
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['sample-list'], refetchType: 'active' })
  expect(rowBox('A-2')).not.toBeChecked()
  expect(rowBox('A-4')).not.toBeChecked()
  expect(rowBox('A-1')).toBeChecked()
  expect(rowBox('A-3')).toBeChecked()

  const dialog = screen.getByRole('dialog', { name: 'Delete 2 samples?' })
  const list = within(dialog).getByRole('list', { name: 'Chosen sample IDs' })
  expect(within(list).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['A-1', 'A-3'])

  await user.click(within(dialog).getByRole('button', { name: 'Delete selected' }))
  await screen.findByText('2 samples were deleted.')
  expect(deleteCalls(fetchMock)).toHaveLength(2)
  expect(deleteCalls(fetchMock)[1]?.[1]?.body).toBe(JSON.stringify({ sample_ids: ['A-1', 'A-3'] }))
  expect(rowBox('A-1')).not.toBeChecked()
  expect(rowBox('A-3')).not.toBeChecked()
})

it('on 404 where nothing chosen remains closes, says so with the focus on it, and fetches the list again', async () => {
  const user = userEvent.setup()
  const fetchMock = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({
      code: 'RESOURCE_NOT_FOUND',
      errors: [{ field: 'sample_ids', code: 'NOT_FOUND', message: 'A-1' }],
    }, { status: 404 }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
  const { client } = open({ rowIds: ['A-1', 'A-9'] })
  const invalidate = vi.spyOn(client, 'invalidateQueries')
  await user.click(rowBox('A-1'))
  await user.click(screen.getByRole('button', { name: 'Delete selected' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete selected' }))

  const notice = await screen.findByText('The chosen samples had already been deleted.')
  expect(notice).toHaveFocus()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(rowBox('A-1')).not.toBeChecked()
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['sample-list'], refetchType: 'active' })

  // The next attempt starts clean: no old message, neither behind the dialog nor in it.
  await user.click(rowBox('A-9'))
  await user.click(screen.getByRole('button', { name: 'Delete selected' }))
  expect(notice).not.toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete selected' }))
  expect(await screen.findByText('1 sample was deleted.')).toHaveFocus()
  expect(deleteCalls(fetchMock)).toHaveLength(2)
})

it('closes the dialog when the last chosen sample leaves the list, so that nothing empty can be confirmed', async () => {
  const user = userEvent.setup()
  const { update } = open({ rowIds: ['A-1', 'A-2'] })
  await user.click(rowBox('A-1'))
  await user.click(screen.getByRole('button', { name: 'Delete selected' }))
  expect(screen.getByRole('dialog', { name: 'Delete 1 sample?' })).toBeVisible()
  update({ rowIds: ['A-2'] })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  // The next tick is a new choice: the dialog waits to be asked for.
  await user.click(rowBox('A-2'))
  expect(screen.getByText('1 selected')).toBeVisible()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('ticks nothing on the page that Back shows when the request sent before it fails', async () => {
  const user = userEvent.setup()
  let answer: (response: Response) => void = () => undefined
  vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise<Response>((resolve) => { answer = resolve }))
  const { client } = open({ rowIds: ['A-1', 'A-2'], initialEntries: ['/samples', '/samples?page=2'] })
  const invalidate = vi.spyOn(client, 'invalidateQueries')
  await user.click(headBox())
  await user.click(screen.getByRole('button', { name: 'Delete selected' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete selected' }))
  await user.click(screen.getByText('browser back'))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  answer(Response.json({ code: 'RESOURCE_NOT_FOUND', errors: [{ field: 'sample_ids', code: 'NOT_FOUND', message: 'A-1' }] }, { status: 404 }))
  await waitFor(() => expect(invalidate).toHaveBeenCalled())
  expect(rowBox('A-2')).not.toBeChecked()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('ticks no box in the head of an empty page', () => {
  render(tree({ rowIds: [], withHead: true }, ['/samples'], new QueryClient()))
  expect(headBox()).not.toBeChecked()
})

it('translates choice, bar and dialog into Thai live when the language switches', async () => {
  const user = userEvent.setup()
  open({ rowIds: ['A-1', 'A-2'] })
  await user.click(rowBox('A-1'))
  expect(screen.getByText('1 selected')).toBeVisible()

  await user.click(screen.getByRole('button', { name: 'switch language' }))
  expect(thaiHeadBox()).toBeInTheDocument()
  expect(asInput(screen.getByRole('checkbox', { name: 'เลือก A-1' }))).toBeChecked()
  expect(screen.getByText('เลือกแล้ว 1 รายการ')).toBeVisible()

  await user.click(screen.getByRole('checkbox', { name: 'เลือก A-2' }))
  expect(screen.getByText('เลือกแล้ว 2 รายการ')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'ลบที่เลือก' }))
  const dialog = screen.getByRole('dialog', { name: 'ลบตัวอย่าง 2 รายการหรือไม่' })
  expect(dialog).toHaveAccessibleDescription('ตัวอย่าง 2 รายการและผลตรวจสารพิษพร้อมประวัติขั้นตอนจะถูกลบถาวร ไม่สามารถย้อนกลับได้')
  expect(within(dialog).getByRole('list', { name: 'รหัสตัวอย่างที่เลือก' })).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'switch language' }))
  expect(screen.getByRole('dialog', { name: 'Delete 2 samples?' })).toBeVisible()
})
