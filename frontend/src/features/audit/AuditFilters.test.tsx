import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useMemo, useRef, useState } from 'react'
import { Link, MemoryRouter, UNSAFE_createMemoryHistory, unstable_HistoryRouter as HistoryRouter, useNavigate, useSearchParams } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import { AuditFilters } from './AuditFilters'
import { AuditList } from './AuditList'
import { parseAuditCriteria } from './auditCriteria'

// While it is set, a navigation stays on its way, as on a page that takes long to render.
let slow: Promise<void> | undefined

function slowPage() {
  let arrive = () => {}
  slow = new Promise((resolve) => { arrive = resolve })
  return () => act(async () => {
    slow = undefined
    arrive()
  })
}

type HostProps = { onChange: (next: URLSearchParams) => void; onRemoved: () => void }

function Host({ onChange, onRemoved }: HostProps) {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const clearingRef = useRef(false)
  if (slow) throw slow
  const criteria = useMemo(() => parseAuditCriteria(params), [params])
  return (
    <>
      {criteria && (
        <AuditFilters criteria={criteria} token="token" onChange={(next) => { onChange(next); setParams(next) }} onRemoved={onRemoved}
          onCleared={() => { clearingRef.current = true }} clearingRef={clearingRef} focusRequest={0} />
      )}
      <output aria-label="url">{params.toString()}</output>
      <Link to="/audit?resource_type=sample&resource_id=C-3">Sample C-3</Link>
      <button type="button" onClick={() => navigate(-1)}>Back</button>
    </>
  )
}

function open(query = '', locale: Locale = 'en') {
  const onChange = vi.fn<(next: URLSearchParams) => void>()
  const onRemoved = vi.fn()
  render(
    <MemoryRouter initialEntries={[`/audit?${query}`]}>
      <LocaleContext value={{ locale, setLocale: () => undefined }}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <Host onChange={onChange} onRemoved={onRemoved} />
        </QueryClientProvider>
      </LocaleContext>
    </MemoryRouter>,
  )
  return {
    onChange,
    onRemoved,
    last: () => onChange.mock.lastCall?.[0].toString(),
    url: () => screen.getByRole('status', { name: 'url' }).textContent,
  }
}

afterEach(() => {
  slow = undefined
  vi.restoreAllMocks()
})

it('toggles activity groups', async () => {
  const { last } = open('group=import')
  expect(screen.getByRole('checkbox', { name: 'Import' })).toBeChecked()
  await userEvent.click(screen.getByRole('checkbox', { name: 'Sign-in' }))
  expect(last()).toBe('group=sign_in&group=import')
  await userEvent.click(screen.getByRole('checkbox', { name: 'Import' }))
  expect(last()).toBe('group=sign_in')
})

it('names the from and to calendar buttons after their fields in English', () => {
  open()
  expect(screen.getByRole('button', { name: 'Open calendar From date' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Open calendar To date' })).toBeVisible()
})

it('names the from and to calendar buttons after their fields in Thai', () => {
  open('', 'th')
  expect(screen.getByRole('button', { name: 'เปิดปฏิทิน ตั้งแต่วันที่' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'เปิดปฏิทิน ถึงวันที่' })).toBeVisible()
})

it('filters by a date range typed as dd/mm/yyyy', async () => {
  const { last } = open()
  await userEvent.type(screen.getByRole('textbox', { name: 'From date' }), '01022026')
  expect(last()).toBe('date_from=2026-02-01')
  await userEvent.type(screen.getByRole('textbox', { name: 'To date' }), '28022026')
  expect(last()).toBe('date_from=2026-02-01&date_to=2026-02-28')
})

it('says that a text is no date, leaves it out of the filters, and empties it on Clear filters', async () => {
  const { onChange } = open('group=sample')
  const user = userEvent.setup()
  const box = () => screen.getByRole('textbox', { name: 'From date' })
  await user.type(box(), '31022026')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  await user.click(screen.getByRole('textbox', { name: 'To date' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a real date as dd/mm/yyyy.')
  expect(box()).toHaveValue('31/02/2026')
  expect(onChange).not.toHaveBeenCalled()

  await user.click(screen.getByRole('link', { name: 'Clear filters' }))
  expect(box()).toHaveValue('')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('takes a sample id on Enter or on leaving the box, and only when it changed', async () => {
  const { onChange, last } = open('resource_type=sample&resource_id=A-1')
  const box = screen.getByRole('textbox', { name: 'Sample ID' })
  expect(box).toHaveValue('A-1')
  await userEvent.click(box)
  await userEvent.keyboard('{Enter}')
  await userEvent.tab()
  expect(onChange).not.toHaveBeenCalled()
  await userEvent.clear(box)
  await userEvent.type(box, ' B-2 {Enter}')
  expect(last()).toBe('resource_type=sample&resource_id=B-2')
  await userEvent.clear(box)
  await userEvent.tab()
  expect(last()).toBe('')
})

it('keeps the box in place while a sample id is committed', async () => {
  open()
  const box = screen.getByRole('textbox', { name: 'Sample ID' })
  await userEvent.type(box, ' B-2 {Enter}')
  expect(box).toHaveValue('B-2')
  expect(box).toHaveFocus()
})

it('shows the person filter by name and removes it', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ user: { name: 'Bee' } }))
  const { last } = open('user_id=2&group=export')
  const chip = await screen.findByRole('button', { name: /Person: Bee/ })
  expect(chip).toHaveAccessibleName(/Remove filter/)
  expect(request).toHaveBeenCalledWith('/api/v1/users/2', expect.anything())
  await userEvent.click(chip)
  expect(last()).toBe('group=export')
})

it('still shows a removable chip for a person who cannot be read', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ code: 'USER_NOT_FOUND' }, { status: 404 }))
  open('user_id=9')
  expect(await screen.findByRole('button', { name: /Unknown person \(#9\)/ })).toBeVisible()
})

it('shows an account item as a chip, in Thai too, and offers to clear all', async () => {
  const { last } = open('resource_type=user&resource_id=4', 'th')
  expect(screen.getByRole('textbox', { name: 'รหัสตัวอย่าง' })).toHaveValue('')
  expect(screen.getByRole('link', { name: 'ล้างตัวกรอง' })).toHaveAttribute('href', '/audit')
  await userEvent.click(screen.getByRole('button', { name: /รายการ: บัญชี #4/ }))
  expect(last()).toBe('')
})

it('offers to clear only when there is something to clear, and then at once', async () => {
  open()
  expect(screen.queryByRole('link', { name: 'Clear filters' })).not.toBeInTheDocument()
  await userEvent.type(screen.getByRole('textbox', { name: 'Sample ID' }), 'B-2')
  expect(screen.queryByRole('link', { name: 'Clear filters' })).not.toBeInTheDocument()
  const finish = slowPage()
  await userEvent.click(screen.getByRole('checkbox', { name: 'Sign-in' }))
  expect(screen.getByRole('link', { name: 'Clear filters' })).toBeVisible()
  await finish()
  expect(screen.getByRole('link', { name: 'Clear filters' })).toBeVisible()
})

it('builds each change on the one before it while the page still renders that', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ user: { name: 'Bee' } }))
  const { last, onRemoved, url } = open('group=export&user_id=2')
  const chip = await screen.findByRole('button', { name: /Person: Bee/ })
  const finish = slowPage()
  await userEvent.type(screen.getByRole('textbox', { name: 'Sample ID' }), 'B-2')
  await userEvent.click(chip)
  expect(last()).toBe('group=export&resource_type=sample&resource_id=B-2')
  expect(onRemoved).toHaveBeenCalledOnce()
  expect(chip).not.toBeInTheDocument()

  await userEvent.click(screen.getByRole('checkbox', { name: 'Sign-in' }))
  expect(screen.getByRole('checkbox', { name: 'Sign-in' })).toBeChecked()
  await userEvent.type(screen.getByRole('textbox', { name: 'To date' }), '28022026')
  // A start after the end takes the end along.
  await userEvent.type(screen.getByRole('textbox', { name: 'From date' }), '05032026')
  expect(screen.getByRole('textbox', { name: 'To date' })).toHaveValue('05/03/2026')
  await userEvent.type(screen.getByRole('textbox', { name: 'Sample ID' }), '2{Enter}')
  expect(url()).toBe('group=export&user_id=2')

  await finish()
  expect(url()).toBe('resource_type=sample&resource_id=B-22&group=sign_in&group=export&date_to=2026-03-05&date_from=2026-03-05')
  expect(screen.getByRole('textbox', { name: 'Sample ID' })).toHaveValue('B-22')
  expect(screen.getByRole('textbox', { name: 'From date' })).toHaveValue('05/03/2026')
})

it('leaves text being typed alone when a group changes while the box keeps the focus', async () => {
  const { url } = open()
  const box = screen.getByRole('textbox', { name: 'Sample ID' })
  await userEvent.type(box, 'B-2 ')
  fireEvent.click(screen.getByRole('checkbox', { name: 'Sign-in' }))
  expect(url()).toBe('group=sign_in')
  expect(box).toHaveValue('B-2 ')
  await userEvent.tab()
  expect(url()).toBe('group=sign_in&resource_type=sample&resource_id=B-2')
})

it('never brings typed text back after "Clear filters", Back, or a link to another sample', async () => {
  const { url } = open('group=sign_in')
  const box = screen.getByRole('textbox', { name: 'Sample ID' })

  // The click empties the box without sending its text.
  await userEvent.type(box, 'B-2')
  await userEvent.click(screen.getByRole('link', { name: 'Clear filters' }))
  expect(url()).toBe('')
  expect(box).toHaveValue('')

  // Below, the box keeps the focus, so its text was not sent.
  await userEvent.click(screen.getByRole('checkbox', { name: 'Sign-in' }))
  await userEvent.click(screen.getByRole('checkbox', { name: 'Export' }))
  await userEvent.type(box, 'B-2')
  fireEvent.click(screen.getByRole('button', { name: 'Back' }))
  expect(url()).toBe('group=sign_in')
  expect(box).toHaveValue('')
  await userEvent.type(box, 'B-9')
  fireEvent.click(screen.getByRole('link', { name: 'Sample C-3' }))
  expect(url()).toBe('resource_type=sample&resource_id=C-3')
  expect(box).toHaveValue('C-3')
  await userEvent.click(screen.getByRole('checkbox', { name: 'Export' }))
  expect(url()).toBe('resource_type=sample&resource_id=C-3&group=export')
})

function HistoryHost({ onChange, onRemoved, withList = false }: HostProps & { withList?: boolean }) {
  const [params, setParams] = useSearchParams()
  const [focusRequest, setFocusRequest] = useState(0)
  const clearingRef = useRef(false)
  if (slow) throw slow
  const criteria = useMemo(() => parseAuditCriteria(params), [params])
  const focusFilters = () => { onRemoved(); setFocusRequest((count) => count + 1) }
  const clearFilters = () => { clearingRef.current = true; focusFilters() }
  return (
    <>
      {criteria && (
        <>
          <AuditFilters criteria={criteria} token="token" onChange={(next) => { onChange(next); setParams(next) }}
            onRemoved={focusFilters} onCleared={clearFilters} clearingRef={clearingRef} focusRequest={focusRequest} />
          {withList && (
            <AuditList key={criteria.toString()} query={criteria.toString()} token="token" onSignIn={() => undefined} onCleared={clearFilters} />
          )}
        </>
      )}
      <p>Log entries</p>
    </>
  )
}

function openHistory(query = '', withList = false) {
  const history = UNSAFE_createMemoryHistory({ initialEntries: [`/audit?${query}`], v5Compat: true })
  const onChange = vi.fn<(next: URLSearchParams) => void>()
  const onRemoved = vi.fn()
  render(
    <HistoryRouter history={history}>
      <LocaleContext value={{ locale: 'en', setLocale: () => undefined }}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <HistoryHost onChange={onChange} onRemoved={onRemoved} withList={withList} />
        </QueryClientProvider>
      </LocaleContext>
    </HistoryRouter>,
  )
  return {
    onChange,
    onRemoved,
    history,
    index: () => history.index,
    address: () => history.location.pathname + history.location.search,
  }
}

it('sends nothing from the box on Clear filters, adds one entry /audit, and brings nothing back on Back', async () => {
  const { onChange, onRemoved, history, index, address } = openHistory('group=sign_in')
  const box = screen.getByRole('textbox', { name: 'Sample ID' })
  await userEvent.type(box, 'B-2')
  const finish = slowPage()

  await userEvent.click(screen.getByRole('link', { name: 'Clear filters' }))
  // The navigation is still on its way, and no filter was sent.
  expect(onChange).not.toHaveBeenCalled()
  expect(index()).toBe(1)
  expect(address()).toBe('/audit')

  await finish()
  expect(address()).toBe('/audit')
  expect(box).toHaveValue('')
  expect(index()).toBe(1)
  expect(onChange).not.toHaveBeenCalled()
  expect(onRemoved).toHaveBeenCalledOnce()

  await act(async () => { history.go(-1) })
  expect(address()).toBe('/audit?group=sign_in')
  expect(box).toHaveValue('')
  expect(onChange).not.toHaveBeenCalled()
})

it('empties text typed into the box when nothing in the box itself was applied (account filter applied)', async () => {
  const { onChange, index, address } = openHistory('resource_type=user&resource_id=4')
  const box = screen.getByRole('textbox', { name: 'Sample ID' })
  await userEvent.type(box, 'B-2')
  await userEvent.click(screen.getByRole('link', { name: 'Clear filters' }))
  expect(onChange).not.toHaveBeenCalled()
  expect(index()).toBe(1)
  expect(address()).toBe('/audit')
  expect(box).toHaveValue('')
})

it('sends nothing either when a screen reader clicks "Clear filters", and sends again once the box was entered', async () => {
  const { onChange, index, address } = openHistory('resource_type=sample&resource_id=A-1')
  const box = screen.getByRole('textbox', { name: 'Sample ID' })
  await userEvent.clear(box)
  await userEvent.type(box, 'B-2')
  const finish = slowPage()

  // No press before the click.
  fireEvent.click(screen.getByRole('link', { name: 'Clear filters' }))
  expect(onChange).not.toHaveBeenCalled()
  expect(index()).toBe(1)
  expect(address()).toBe('/audit')

  await finish()
  expect(onChange).not.toHaveBeenCalled()
  expect(box).toHaveValue('')
  expect(address()).toBe('/audit')

  // Once the box is focused again, leaving it by Tab sends what is typed in it.
  await userEvent.click(box)
  await userEvent.type(box, 'C-9')
  await userEvent.tab()
  expect(onChange.mock.lastCall?.[0].toString()).toBe('resource_type=sample&resource_id=C-9')
  expect(address()).toBe('/audit?resource_type=sample&resource_id=C-9')
})

it('sends the box on Tab, a click beside it, a group click and a date click (also after Clear), and Enter still sends', async () => {
  const { history, index } = openHistory('group=export')
  const box = screen.getByRole('textbox', { name: 'Sample ID' })
  const search = () => new URLSearchParams(history.location.search)

  await userEvent.click(box)
  await userEvent.type(box, 'T-1')
  await userEvent.tab()
  expect(search().get('resource_id')).toBe('T-1')
  expect(search().get('group')).toBe('export')
  expect(index()).toBe(1)

  // Leave the box for Clear filters: nothing from the box goes into the history.
  await userEvent.click(box)
  await userEvent.type(box, 'B-2')
  await userEvent.click(screen.getByRole('link', { name: 'Clear filters' }))
  expect(index()).toBe(2)
  expect(search().toString()).toBe('')
  expect(box).toHaveValue('')

  await userEvent.click(box)
  await userEvent.type(box, 'Click1')
  await userEvent.click(screen.getByText('Log entries'))
  expect(search().get('resource_id')).toBe('Click1')
  expect(index()).toBe(3)

  await userEvent.click(box)
  await userEvent.clear(box)
  await userEvent.type(box, 'Group1')
  await userEvent.click(screen.getByRole('checkbox', { name: 'Import' }))
  expect(search().get('resource_id')).toBe('Group1')

  await userEvent.click(box)
  await userEvent.clear(box)
  await userEvent.type(box, 'Date1')
  const from = screen.getByRole('textbox', { name: 'From date' })
  await userEvent.click(from)
  expect(search().get('resource_id')).toBe('Date1')
  expect(from).toHaveFocus()
  await userEvent.type(from, '01022026')
  expect(search().get('date_from')).toBe('2026-02-01')
  expect(search().get('resource_id')).toBe('Date1')

  await userEvent.type(box, 'B{Enter}')
  expect(box).toHaveFocus()
  expect(search().get('resource_id')).toBe('Date1B')
})

function clearLink(index: number) {
  const link = screen.getAllByRole('link', { name: 'Clear filters' })[index]
  if (!link) throw new Error('Expected a clear link')
  return link
}

const filtersPanel = () => screen.getByRole('region', { name: 'Filters' })

/** A real press, one event per act: mousedown and the focus it moves unless prevented, then mouseup and click only while the link is still in the document. */
async function pressDown(link: HTMLElement) {
  const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })
  await act(async () => { link.dispatchEvent(down) })
  if (!down.defaultPrevented) await act(async () => { link.focus() })
}

async function pressUp(link: HTMLElement) {
  if (link.isConnected) await act(async () => { fireEvent.mouseUp(link, { button: 0 }) })
}

async function clickIfConnected(link: HTMLElement) {
  if (link.isConnected) await act(async () => { fireEvent.click(link, { button: 0 }) })
}

function mockEmptyLog() {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ data: [], next_before: null }))
}

it.each([
  ['the filter panel', 0],
  ['an empty result', 1],
])('a real press on "Clear filters" in %s clears to /audit in one history entry, with focus on the panel and Back clean', async (_, index) => {
  mockEmptyLog()
  const { onChange, history, index: at, address } = openHistory('group=sign_in', true)
  await screen.findByText('No activity matches these filters.')
  const box = screen.getByRole('textbox', { name: 'Sample ID' })
  await userEvent.click(box)
  await userEvent.type(box, 'B-2')
  const link = clearLink(index)
  expect(screen.getAllByRole('link', { name: 'Clear filters' })).toHaveLength(2)
  expect(at()).toBe(0)

  await pressDown(link)
  // After mousedown and React's work, the focus and the URL have not moved and the link is still there.
  expect(link.isConnected).toBe(true)
  expect(box).toHaveFocus()
  expect(box).toHaveValue('B-2')
  expect(address()).toBe('/audit?group=sign_in')
  expect(onChange).not.toHaveBeenCalled()

  await pressUp(link)
  await clickIfConnected(link)
  expect(onChange).not.toHaveBeenCalled()
  expect(address()).toBe('/audit')
  expect(at()).toBe(1)

  await screen.findByText('No activity has been recorded yet.')
  expect(box).toHaveValue('')
  await waitFor(() => expect(filtersPanel()).toHaveFocus())
  expect(at()).toBe(1)
  expect(onChange).not.toHaveBeenCalled()

  await act(async () => { history.go(-1) })
  expect(address()).toBe('/audit?group=sign_in')
  expect(at()).toBe(0)
  expect(box).toHaveValue('')
  expect(screen.getByRole('checkbox', { name: 'Sign-in' })).toBeChecked()
  expect(onChange).not.toHaveBeenCalled()
})

it.each([
  ['the filter panel', 0],
  ['an empty result', 1],
])('while /audit is still on its way after a press from %s, leaving the box by Tab sends nothing and nothing typed comes back', async (_, index) => {
  mockEmptyLog()
  const { onChange, history, index: at, address } = openHistory('group=sign_in', true)
  await screen.findByText('No activity matches these filters.')
  const box = screen.getByRole('textbox', { name: 'Sample ID' })
  await userEvent.click(box)
  await userEvent.type(box, 'B-2')
  const link = clearLink(index)
  const finish = slowPage()

  await pressDown(link)
  expect(link.isConnected).toBe(true)
  expect(box).toHaveFocus()
  expect(address()).toBe('/audit?group=sign_in')
  await pressUp(link)
  await clickIfConnected(link)
  expect(box).toHaveFocus()
  await userEvent.tab()

  expect(box).not.toHaveFocus()
  expect(address()).toBe('/audit')
  expect(at()).toBe(1)
  expect(onChange).not.toHaveBeenCalled()

  await finish()
  expect(address()).toBe('/audit')
  expect(box).toHaveValue('')
  await waitFor(() => expect(filtersPanel()).toHaveFocus())
  expect(at()).toBe(1)
  expect(onChange).not.toHaveBeenCalled()

  await act(async () => { history.go(-1) })
  expect(address()).toBe('/audit?group=sign_in')
  expect(box).toHaveValue('')
  expect(onChange).not.toHaveBeenCalled()
})

it.each<[index: number, keys: string]>([
  [0, '[MouseRight]'], [0, '[MouseMiddle]'], [0, '[MouseLeft>]'],
  [1, '[MouseRight]'], [1, '[MouseMiddle]'], [1, '[MouseLeft>]'],
])('keeps typed text when "Clear filters" link #%s is pressed without a click (%s)', async (index, keys) => {
  mockEmptyLog()
  const { onChange, onRemoved, address } = openHistory('resource_type=sample&resource_id=A-1', true)
  await screen.findByText('No activity matches these filters.')
  const box = screen.getByRole('textbox', { name: 'Sample ID' })
  await userEvent.type(box, 'B')

  await userEvent.pointer({ keys, target: clearLink(index) })
  expect(box).toHaveValue('A-1B')
  expect(box).toHaveFocus()
  expect(address()).toBe('/audit?resource_type=sample&resource_id=A-1')
  expect(onChange).not.toHaveBeenCalled()
  expect(onRemoved).not.toHaveBeenCalled()

  await userEvent.tab()
  expect(onChange.mock.lastCall?.[0].toString()).toBe('resource_type=sample&resource_id=A-1B')
})

it.each([
  ['the filter panel', 0],
  ['an empty result', 1],
])('keeps typed text when "Clear filters" in %s opens elsewhere, and Tab then sends it', async (_, index) => {
  mockEmptyLog()
  const { onChange, onRemoved, address } = openHistory('group=sign_in', true)
  await screen.findByText('No activity matches these filters.')
  const box = screen.getByRole('textbox', { name: 'Sample ID' })
  await userEvent.type(box, 'B-2')
  const link = clearLink(index)
  link.addEventListener('click', (event) => event.preventDefault()) // jsdom cannot open a tab

  for (const key of ['ctrlKey', 'metaKey', 'shiftKey', 'altKey']) {
    fireEvent.click(link, { [key]: true })
    expect(box).toHaveValue('B-2')
    expect(onChange).not.toHaveBeenCalled()
    expect(onRemoved).not.toHaveBeenCalled()
    expect(address()).toBe('/audit?group=sign_in')
  }

  await userEvent.tab()
  expect(onChange.mock.lastCall?.[0].toString()).toBe('group=sign_in&resource_type=sample&resource_id=B-2')
})

it('keeps and commits typed text when a chip is removed by mouse, as today', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ user: { name: 'Bee' } }))
  const { history, onChange } = openHistory('user_id=2&group=export')
  const chip = await screen.findByRole('button', { name: /Person: Bee/ })
  const box = screen.getByRole('textbox', { name: 'Sample ID' })
  await userEvent.click(box)
  await userEvent.type(box, 'B-2')

  await userEvent.click(chip)
  await waitFor(() => expect(filtersPanel()).toHaveFocus())
  expect(history.location.search).toBe('?group=export&resource_type=sample&resource_id=B-2')
  expect(box).toHaveValue('B-2')
  expect(onChange.mock.lastCall?.[0].toString()).toBe('group=export&resource_type=sample&resource_id=B-2')
  expect(screen.queryByRole('button', { name: /Person:/ })).not.toBeInTheDocument()
})

it('keeps and commits typed text when a chip is removed by keyboard, as today', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ user: { name: 'Bee' } }))
  const { history, onChange } = openHistory('user_id=2&group=export')
  const chip = await screen.findByRole('button', { name: /Person: Bee/ })
  const box = screen.getByRole('textbox', { name: 'Sample ID' })
  await userEvent.click(box)
  await userEvent.type(box, 'B-2')

  await userEvent.tab()
  expect(chip).toHaveFocus()
  expect(onChange.mock.lastCall?.[0].toString()).toBe('group=export&user_id=2&resource_type=sample&resource_id=B-2')
  await userEvent.keyboard('{Enter}')

  await waitFor(() => expect(filtersPanel()).toHaveFocus())
  expect(history.location.search).toBe('?group=export&resource_type=sample&resource_id=B-2')
  expect(box).toHaveValue('B-2')
  expect(screen.queryByRole('button', { name: /Person:/ })).not.toBeInTheDocument()
})

it('keeps and commits typed text when a screen reader removes a chip', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ user: { name: 'Bee' } }))
  const { address } = openHistory('user_id=2&group=export')
  const chip = await screen.findByRole('button', { name: /Person: Bee/ })
  const box = screen.getByRole('textbox', { name: 'Sample ID' })
  await userEvent.type(box, 'B-2')

  fireEvent.click(chip)
  await waitFor(() => expect(filtersPanel()).toHaveFocus())
  expect(box).toHaveValue('B-2')
  expect(address()).toBe('/audit?group=export&resource_type=sample&resource_id=B-2')
})

it('sends nothing from the box when a screen reader clicks "Clear filters" in the empty result, and sends again once the box is entered', async () => {
  mockEmptyLog()
  const { onChange, index: at, address } = openHistory('group=sign_in', true)
  await screen.findByText('No activity matches these filters.')
  const box = screen.getByRole('textbox', { name: 'Sample ID' })
  await userEvent.click(box)
  await userEvent.type(box, 'B-2')

  fireEvent.click(clearLink(1))
  expect(onChange).not.toHaveBeenCalled()
  expect(address()).toBe('/audit')
  expect(at()).toBe(1)

  await screen.findByText('No activity has been recorded yet.')
  await waitFor(() => expect(box).toHaveValue(''))
  expect(filtersPanel()).toHaveFocus()

  await userEvent.click(box)
  await userEvent.type(box, 'C-9')
  await userEvent.tab()
  expect(onChange.mock.lastCall?.[0].toString()).toBe('resource_type=sample&resource_id=C-9')
})

it('takes focus on a focus request only, not again when the language changes', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const tree = (locale: Locale) => (
    <MemoryRouter initialEntries={['/audit?group=sign_in']}>
      <LocaleContext value={{ locale, setLocale: () => undefined }}>
        <QueryClientProvider client={client}>
          <HistoryHost onChange={() => undefined} onRemoved={() => undefined} />
        </QueryClientProvider>
      </LocaleContext>
    </MemoryRouter>
  )
  const view = render(tree('en'))
  const panel = filtersPanel()
  expect(panel).not.toHaveFocus()

  await userEvent.click(screen.getByRole('link', { name: 'Clear filters' }))
  await waitFor(() => expect(panel).toHaveFocus())
  expect(screen.queryByRole('link', { name: 'Clear filters' })).not.toBeInTheDocument()

  const box = screen.getByRole('textbox', { name: 'Sample ID' })
  await userEvent.click(box)
  expect(box).toHaveFocus()

  await view.rerender(tree('th'))
  expect(screen.getByRole('textbox', { name: 'รหัสตัวอย่าง' })).toBe(box)
  expect(box).toHaveFocus()
  expect(panel).not.toHaveFocus()
})
