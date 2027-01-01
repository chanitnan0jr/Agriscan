import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useNavigate, useSearchParams } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { LocaleContext } from '../../shared/i18n/locale'
import { SampleFilters } from './SampleFilters'

const locations = [
  { region: 'Northern', province: 'Chiang Rai' },
  { region: 'Central', province: 'Bangkok' },
  { region: 'Northern', province: 'Chiang Mai' },
  { region: 'Central', province: '' },
  { region: 'Northern', province: 'Chiang Mai' },
  { region: '', province: 'Unknown region' },
]
const ready = { status: 'ready', locations, subTypes: ['Maize', 'Rice'] } as const

/** The trigger of a multi-choice field, by its full accessible name. */
const trigger = (name: string) => screen.getByLabelText(name)
const group = (field: string) => within(screen.getByRole('group', { name: field, hidden: true }))
const box = (field: string, name: string) => group(field).getByRole('checkbox', { name, hidden: true })
const radio = (field: string, name: string) => group(field).getByRole('radio', { name, hidden: true })
/** Option values offered, without the All box. */
const pickerChoices = (field: string) => group(field).getAllByRole('checkbox', { hidden: true }).slice(1).map((input) => input.getAttribute('value'))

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

beforeEach(() => { slow = undefined })
afterEach(() => { vi.restoreAllMocks() })

function open(initial: string, options: Parameters<typeof SampleFilters>[0]['options'] = ready) {
  const change = vi.fn()
  function FormRoute() {
    const [params, setParams] = useSearchParams()
    const navigate = useNavigate()
    if (slow) throw slow
    return <>
      <SampleFilters criteria={params} options={options} onChange={(next, replace) => {
        change(next.toString(), replace)
        setParams(next, { replace })
      }} />
      <button type="button" onClick={() => navigate(-1)}>Go back</button>
      <button type="button" onClick={() => navigate(1)}>Go forward</button>
      <button type="button" onClick={() => navigate('?search=External', { state: { origin: 'link' } })}>Open external query</button>
    </>
  }
  const view = render(<MemoryRouter initialEntries={[initial]}><LocaleProvider><FormRoute /></LocaleProvider></MemoryRouter>)
  return { change, ...view }
}

it('waits while typing, applies with Enter, normalizes values and preserves focus and sort', async () => {
  // No per-key delay: under a loaded full-suite run, paced typing could outlast the debounce and commit mid-word.
  const user = userEvent.setup({ delay: null })
  const { change } = open('/samples?sort=sample_id_asc&page=3')
  expect(screen.queryByRole('button', { name: 'Apply filters' })).not.toBeInTheDocument()
  const search = screen.getByRole('textbox', { name: /Search by sample ID/ })
  expect(screen.getByRole('region', { name: 'Sample filters' })).toBeVisible()
  expect(screen.queryByRole('button', { name: /^Filters/ })).not.toBeInTheDocument()
  await user.click(screen.getByLabelText('Date range'))
  expect(screen.getByLabelText('Start date')).toHaveValue('')
  expect(screen.getByLabelText('End date')).toHaveValue('')
  await user.click(search)
  await user.type(search, ' Rice ')
  expect(change).not.toHaveBeenCalled()
  await waitFor(() => expect(change).toHaveBeenCalledExactlyOnceWith('search=Rice&sort=sample_id_asc', true))
  expect(search).toHaveFocus()
  expect(await screen.findByRole('link', { name: 'Clear filters' })).toHaveAttribute('href', '/samples?sort=sample_id_asc')
  await user.type(search, '{Enter}')
  expect(change).toHaveBeenCalledOnce()
  await user.clear(search)
  await user.type(search, 'Maize{Enter}')
  expect(change).toHaveBeenLastCalledWith('search=Maize&sort=sample_id_asc', true)
  expect(search).toHaveFocus()
})

it('waits for composition to finish and ignores Enter from the IME', async () => {
  const { change } = open('/samples')
  const input = screen.getByRole('textbox', { name: /Search by sample ID/ })
  fireEvent.compositionStart(input)
  fireEvent.change(input, { target: { value: 'ข้า' } })
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
  expect(change).not.toHaveBeenCalled()
  fireEvent.compositionEnd(input, { data: 'ข้าว', target: { value: 'ข้าว' } })
  await waitFor(() => expect(change).toHaveBeenCalledExactlyOnceWith('search=%E0%B8%82%E0%B9%89%E0%B8%B2%E0%B8%A7', true))
})

it('validates the date group, keeps the last valid dates when another filter changes and accepts one boundary', async () => {
  const user = userEvent.setup()
  const { change } = open('/samples?from=2026-05-01&to=2026-05-20')
  await user.click(screen.getByLabelText('01/05/2026 – 20/05/2026'))
  const from = screen.getByLabelText('Start date')
  const to = screen.getByLabelText('End date')
  await user.click(from)
  fireEvent.change(from, { target: { value: '01/06/2026' } })
  await user.click(to)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  await user.keyboard('{Enter}')
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid collection date range.')
  expect(change).not.toHaveBeenCalled()
  await user.click(radio('Food or feed', 'Animal feed'))
  expect(change).toHaveBeenLastCalledWith('food_feed_type=feed&from=2026-05-01&to=2026-05-20', false)
  expect(from).toHaveValue('01/06/2026')
  await user.click(to)
  fireEvent.change(to, { target: { value: '' } })
  await user.tab()
  await user.tab()
  expect(change).toHaveBeenLastCalledWith('food_feed_type=feed&from=2026-06-01', false)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /^Remove filter: Start date / }))
  expect(change).toHaveBeenLastCalledWith('food_feed_type=feed', false)
})

it('commits a selection without sending half-written search text composed with an IME', async () => {
  const { change } = open('/samples')
  const search = screen.getByRole('textbox', { name: /Search by sample ID/ })
  fireEvent.compositionStart(search)
  fireEvent.change(search, { target: { value: 'ข้า' } })
  fireEvent.click(box('Variety', 'Rice'))
  expect(change).toHaveBeenCalledExactlyOnceWith('sub_type=Rice', false)
  fireEvent.compositionEnd(search, { data: 'ข้าวโพด', target: { value: 'ข้าวโพด' } })
  await waitFor(() => expect(change).toHaveBeenLastCalledWith('search=%E0%B8%82%E0%B9%89%E0%B8%B2%E0%B8%A7%E0%B9%82%E0%B8%9E%E0%B8%94&sub_type=Rice', true))
})

it('feeds Variety from the options, keeps an unlisted current value and commits it to the URL without page', async () => {
  const user = userEvent.setup()
  const { change, unmount } = open('/samples?page=4&sort=sample_id_asc')
  expect(pickerChoices('Variety')).toEqual(['Maize', 'Rice'])
  expect(box('Variety', 'All varieties')).toBeChecked()
  await user.click(trigger('Variety: All varieties'))
  await user.click(box('Variety', 'Maize'))
  expect(change).toHaveBeenCalledExactlyOnceWith('sub_type=Maize&sort=sample_id_asc', false)
  expect(trigger('Variety: Maize')).toHaveAccessibleName('Variety: Maize')
  expect(trigger('Variety: Maize').closest('details')).toHaveAttribute('open')
  await user.click(box('Variety', 'All varieties'))
  expect(change).toHaveBeenLastCalledWith('sort=sample_id_asc', false)
  unmount()
  open('/samples?sub_type=Legacy')
  expect(box('Variety', 'Legacy')).toBeChecked()
  expect(pickerChoices('Variety')).toEqual(['Legacy', 'Maize', 'Rice'])
  expect(screen.getByText('Variety: Legacy')).toBeVisible()
})

it('keeps every tick of several quick ones, shows one chip per value and removes only that value', async () => {
  const user = userEvent.setup()
  const { change } = open('/samples?region=Central&page=2')
  act(() => {
    box('Variety', 'Rice').click()
    box('Variety', 'Maize').click()
    box('Region', 'Northern').click()
  })
  expect(change).toHaveBeenLastCalledWith('region=Central&region=Northern&sub_type=Maize&sub_type=Rice', false)
  expect(trigger('Variety 2: Maize, Rice')).toHaveAccessibleName('Variety 2: Maize, Rice')
  expect(trigger('Variety 2: Maize, Rice')).toHaveTextContent(/^Variety 2$/)
  expect(screen.getByText('Variety: Maize')).toBeVisible()
  expect(screen.getByText('Variety: Rice')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Remove filter: Variety Maize' }))
  expect(change).toHaveBeenLastCalledWith('region=Central&region=Northern&sub_type=Rice', false)
  expect(box('Variety', 'Rice')).toBeChecked()
  expect(box('Variety', 'Maize')).not.toBeChecked()
  await user.click(screen.getByRole('button', { name: 'Go back' }))
  expect(box('Variety', 'Maize')).toBeChecked()
  expect(screen.getByRole('button', { name: 'Remove filter: Variety Maize' })).toBeVisible()
})

it('stops at twenty values of one field and says so in Thai', () => {
  const subTypes = Array.from({ length: 21 }, (_, index) => `V${index + 10}`)
  const query = subTypes.slice(0, 20).map((value) => `sub_type=${value}`).join('&')
  render(<MemoryRouter initialEntries={[`/samples?${query}`]}><LocaleContext value={{ locale: 'th', setLocale: () => undefined }}>
    <SampleFilters criteria={new URLSearchParams(query)} options={{ status: 'ready', locations, subTypes }} onChange={vi.fn()} />
  </LocaleContext></MemoryRouter>)
  expect(box('พันธุ์/ชนิดย่อย', 'V30')).toBeDisabled()
  expect(box('พันธุ์/ชนิดย่อย', 'V29')).toBeEnabled()
  expect(screen.getByText('เลือกได้สูงสุด 20 รายการ')).toBeInTheDocument()
})

it('renders every filter in one compact row with a date range disclosure', async () => {
  const user = userEvent.setup()
  open('/samples')
  expect(screen.getByRole('heading', { level: 2, name: 'Sample filters' })).toHaveClass('sr-only')
  for (const [name, empty] of [['Region', 'All regions'], ['Province', 'All provinces'], ['Variety', 'All varieties']] as const) {
    expect(trigger(`${name}: ${empty}`)).toHaveTextContent(empty)
    expect(trigger(`${name}: ${empty}`)).toHaveAccessibleName(`${name}: ${empty}`)
    expect(box(name, empty)).toBeChecked()
  }
  for (const [name, empty] of [['Food or feed', 'All food / feed'], ['Recorded by', 'All recorders']] as const) {
    expect(trigger(`${name}: ${empty}`)).toHaveTextContent(empty)
    expect(radio(name, empty)).toBeChecked()
  }
  // Every list of the bar looks the same: none is left to the browser.
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  expect(screen.queryByRole('textbox', { name: 'Commodity' })).not.toBeInTheDocument()
  await user.click(screen.getByLabelText('Date range'))
  expect(screen.getByLabelText('Start date')).toHaveAttribute('placeholder', 'dd/mm/yyyy')
  expect(screen.getByLabelText('End date')).toHaveAttribute('placeholder', 'dd/mm/yyyy')
  expect(screen.getByRole('button', { name: 'Open calendar Start date' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Open calendar End date' })).toBeVisible()
  expect(screen.queryByRole('link', { name: 'Clear filters' })).not.toBeInTheDocument()
})

it('offers the provinces of the chosen regions and drops only those a region change leaves outside', async () => {
  const user = userEvent.setup()
  const { change } = open('/samples?sort=sample_id_asc&page=2')
  expect(pickerChoices('Region')).toEqual(['Central', 'Northern'])
  expect(pickerChoices('Province')).toEqual(['Bangkok', 'Chiang Mai', 'Chiang Rai', 'Unknown region'])
  await user.click(box('Province', 'Bangkok'))
  await user.click(box('Province', 'Chiang Mai'))
  await user.click(box('Region', 'Northern'))
  expect(change).toHaveBeenLastCalledWith('region=Northern&province=Chiang+Mai&sort=sample_id_asc', false)
  expect(screen.getByRole('status')).toHaveTextContent('Provinces outside the chosen regions were cleared.')
  expect(pickerChoices('Province')).toEqual(['Chiang Mai', 'Chiang Rai'])
  await user.click(box('Region', 'Central'))
  expect(change).toHaveBeenLastCalledWith('region=Central&region=Northern&province=Chiang+Mai&sort=sample_id_asc', false)
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(pickerChoices('Province')).toEqual(['Bangkok', 'Chiang Mai', 'Chiang Rai'])
  await user.click(box('Province', 'Bangkok'))
  // Removing a region chip prunes too, and keeps the province of the region that stays.
  await user.click(screen.getByRole('button', { name: 'Remove filter: Region Northern' }))
  expect(change).toHaveBeenLastCalledWith('region=Central&province=Bangkok&sort=sample_id_asc', false)
  expect(screen.getByRole('status')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Go back' }))
  expect(box('Province', 'Chiang Mai')).toBeChecked()
  expect(box('Region', 'Northern')).toBeChecked()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Go forward' }))
  expect(box('Region', 'Northern')).not.toBeChecked()
  await user.click(box('Region', 'All regions'))
  expect(change).toHaveBeenLastCalledWith('province=Bangkok&sort=sample_id_asc', false)
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

it('keeps legacy values removable, localizes chips, and preserves sort when removing filters', async () => {
  const user = userEvent.setup()
  const { change } = open('/samples?region=Old&province=Bangkok&food_feed_type=feed&status=flagged&sort=sample_id_asc')
  expect(radio('Food or feed', 'Animal feed')).toBeChecked()
  expect(screen.queryByText('Loading locations…')).not.toBeInTheDocument()
  expect(screen.getByText('Status: Flagged')).toBeVisible()
  expect(screen.getByText('Food or feed: Animal feed')).toBeVisible()
  expect(screen.getByText('Region: Old')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Clear filters' })).toHaveAttribute('href', '/samples?sort=sample_id_asc')
  await user.click(screen.getByRole('button', { name: 'Remove filter: Region Old' }))
  expect(change).toHaveBeenLastCalledWith('province=Bangkok&food_feed_type=feed&status=flagged&sort=sample_id_asc', false)
  await user.click(screen.getByRole('button', { name: 'Remove filter: Province Bangkok' }))
  await user.click(screen.getByRole('button', { name: 'Remove filter: Food or feed Animal feed' }))
  await user.click(screen.getByRole('button', { name: 'Remove filter: Status Flagged' }))
  expect(change).toHaveBeenLastCalledWith('sort=sample_id_asc', false)
  expect(screen.queryByText('Active filters:')).not.toBeInTheDocument()
})

it('lets other filters work while geography is unavailable and retries it independently', async () => {
  const user = userEvent.setup()
  const retry = vi.fn()
  const { change, unmount } = open('/samples?food_feed_type=unknown&status=custom', { status: 'error', retry })
  expect(screen.getByRole('button', { name: 'Province: All provinces' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Variety: All varieties' })).toBeDisabled()
  expect(radio('Food or feed', 'unknown')).toBeChecked()
  expect(radio('Food or feed', 'Food')).toBeEnabled()
  expect(screen.getByText('Food or feed: unknown')).toBeVisible()
  expect(screen.getByText('Status: custom')).toBeVisible()
  await user.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Retry loading locations' }))
  expect(retry).toHaveBeenCalledOnce()
  expect(change).not.toHaveBeenCalled()
  unmount()
  const pending = open('/samples', { status: 'pending' })
  expect(screen.getByText('Loading locations…')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Region: All regions' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Variety: All varieties' })).toBeDisabled()
  await user.click(radio('Food or feed', 'Food'))
  expect(pending.change).toHaveBeenCalledExactlyOnceWith('food_feed_type=food', false)
})

it('shows a change at once while the page still follows, and builds the next one on it', async () => {
  const user = userEvent.setup()
  const { change } = open('/samples')
  const finish = slowPage()
  await user.click(box('Region', 'Northern'))
  await user.click(box('Variety', 'Rice'))
  await user.click(radio('Food or feed', 'Animal feed'))
  expect(change).toHaveBeenLastCalledWith('region=Northern&sub_type=Rice&food_feed_type=feed', false)
  expect(box('Region', 'Northern')).toBeChecked()
  expect(box('Variety', 'Rice')).toBeChecked()
  expect(radio('Food or feed', 'Animal feed')).toBeChecked()
  expect(pickerChoices('Province')).toEqual(['Chiang Mai', 'Chiang Rai'])
  expect(screen.getByRole('button', { name: 'Remove filter: Region Northern' })).toBeVisible()
  await finish()
  expect(box('Region', 'Northern')).toBeChecked()
  expect(change).toHaveBeenCalledTimes(3)
})

it('is empty at once after Clear filters, however long the page takes, and sends no typed text', async () => {
  vi.useFakeTimers()
  try {
    const { change } = open('/samples?search=Rice&region=Northern&province=Chiang+Mai&sub_type=Rice&sample_type=field&food_feed_type=feed&from=2026-05-01&to=2026-05-20&sort=sample_id_asc')
    const search = screen.getByRole('textbox', { name: /Search by sample ID/ })
    fireEvent.click(box('Region', 'Central'))
    fireEvent.click(box('Region', 'Northern'))
    expect(screen.getByRole('status')).toBeInTheDocument() // the province went with its region
    change.mockClear()
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '01042026' } })
    fireEvent.keyDown(screen.getByLabelText('End date'), { key: 'Enter' })
    expect(screen.getByRole('alert')).toBeInTheDocument()
    fireEvent.change(search, { target: { value: 'Maize' } })
    const finish = slowPage()
    fireEvent.click(screen.getByRole('link', { name: 'Clear filters' }))
    const expectEmpty = () => {
      expect(search).toHaveValue('')
      expect(screen.queryByRole('status')).not.toBeInTheDocument()
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      expect(screen.getByLabelText('End date')).toHaveValue('')
      for (const name of ['Date range', 'Region: All regions', 'Province: All provinces', 'Variety: All varieties', 'Sample type: All sample types']) expect(trigger(name)).toBeVisible()
      expect(radio('Food or feed', 'All food / feed')).toBeChecked()
      expect(screen.queryByRole('button', { name: /^Remove filter/ })).not.toBeInTheDocument()
      expect(screen.queryByRole('link', { name: 'Clear filters' })).not.toBeInTheDocument()
    }
    expectEmpty()
    act(() => vi.advanceTimersByTime(350))
    await finish()
    expectEmpty()
    expect(change).toHaveBeenCalledExactlyOnceWith('sort=sample_id_asc', false)
    fireEvent.click(screen.getByRole('button', { name: 'Go back' })) // one step in the history
    expect(search).toHaveValue('Rice')
  } finally {
    vi.useRealTimers()
  }
})

it.each(['ctrlKey', 'metaKey', 'shiftKey', 'altKey'])('keeps its filters and the typed text when Clear filters opens elsewhere (%s)', (key) => {
  const { change } = open('/samples?sub_type=Rice')
  const search = screen.getByRole('textbox', { name: /Search by sample ID/ })
  fireEvent.change(search, { target: { value: 'Maize' } })
  const link = screen.getByRole('link', { name: 'Clear filters' })
  link.addEventListener('click', (event) => event.preventDefault()) // jsdom cannot open another page
  fireEvent.click(link, { [key]: true })
  expect(search).toHaveValue('Maize')
  expect(box('Variety', 'Rice')).toBeChecked()
  expect(change).not.toHaveBeenCalled()
})

it.each([
  ['Clear filters', 'link'],
  ['Open external query', 'button'],
])('sends typed text again after "%s" cut a composition short', (name, role) => {
  vi.useFakeTimers()
  try {
    const { change } = open('/samples?sub_type=Rice')
    const search = screen.getByRole('textbox', { name: /Search by sample ID/ })
    fireEvent.compositionStart(search)
    fireEvent.click(screen.getByRole(role, { name }))
    change.mockClear()
    fireEvent.change(search, { target: { value: 'Maize' } })
    act(() => vi.advanceTimersByTime(350))
    expect(change).toHaveBeenCalledExactlyOnceWith('search=Maize', true)
  } finally {
    vi.useRealTimers()
  }
})

it('waits until the last key before it sends the search', () => {
  vi.useFakeTimers()
  try {
    const { change } = open('/samples')
    const search = screen.getByRole('textbox', { name: /Search by sample ID/ })
    fireEvent.change(search, { target: { value: 'R' } })
    act(() => vi.advanceTimersByTime(200))
    fireEvent.change(search, { target: { value: 'Ri' } })
    act(() => vi.advanceTimersByTime(349))
    expect(change).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(1))
    expect(change).toHaveBeenCalledExactlyOnceWith('search=Ri', true)
  } finally {
    vi.useRealTimers()
  }
})

it('discards a pending search when navigating back', () => {
  vi.useFakeTimers()
  try {
    const { change } = open('/samples')
    fireEvent.click(radio('Food or feed', 'Animal feed'))
    const search = screen.getByRole('textbox', { name: /Search by sample ID/ })
    fireEvent.change(search, { target: { value: 'Rice' } })
    fireEvent.click(screen.getByRole('button', { name: 'Go back' }))
    expect(search).toHaveValue('')
    act(() => vi.advanceTimersByTime(350))
    expect(change).toHaveBeenCalledExactlyOnceWith('food_feed_type=feed', false)
  } finally {
    vi.useRealTimers()
  }
})

it('restores every editable value from a deep link and updates control text when chips are removed', async () => {
  const user = userEvent.setup()
  const { change } = open('/samples?search=Rice&sub_type=Maize&from=2026-05-01&to=2026-05-06')
  await user.click(screen.getByLabelText('01/05/2026 – 06/05/2026'))
  const search = screen.getByRole('textbox', { name: /Search by sample ID/ })
  const variety = box('Variety', 'Maize')
  const from = () => screen.getByLabelText('Start date')
  const to = () => screen.getByLabelText('End date')
  expect(search).toHaveValue('Rice')
  expect(variety).toBeChecked()
  expect(from()).toHaveValue('01/05/2026')
  expect(to()).toHaveValue('06/05/2026')

  await user.click(screen.getByRole('button', { name: /^Remove filter: End date / }))
  expect(to()).toHaveValue('')
  expect(from()).toHaveValue('01/05/2026')
  expect(variety).toBeChecked()
  expect(search).toHaveValue('Rice')
  expect(from()).toHaveAttribute('aria-invalid', 'false')
  expect(change).toHaveBeenLastCalledWith('search=Rice&sub_type=Maize&from=2026-05-01', false)

  await user.click(screen.getByRole('button', { name: /^Remove filter: Search / }))
  expect(search).toHaveValue('')
  expect(variety).toBeChecked()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

it('keeps a fitting province without a notice, and prunes nothing while the locations are unknown', async () => {
  const user = userEvent.setup()
  const { change, unmount } = open('/samples?province=Chiang+Mai')
  await user.click(box('Region', 'Northern'))
  expect(change).toHaveBeenCalledExactlyOnceWith('region=Northern&province=Chiang+Mai', false)
  expect(box('Province', 'Chiang Mai')).toBeChecked()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  unmount()
  const failed = open('/samples?region=Central&region=Northern&province=Bangkok', { status: 'error', retry: vi.fn() })
  await user.click(screen.getByRole('button', { name: 'Remove filter: Region Central' }))
  expect(failed.change).toHaveBeenCalledExactlyOnceWith('region=Northern&province=Bangkok', false)
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

it('does not search during composition or after the form is unmounted', () => {
  vi.useFakeTimers()
  try {
    const { change, unmount } = open('/samples')
    const search = screen.getByRole('textbox', { name: /Search by sample ID/ })
    fireEvent.change(search, { target: { value: 'Ri' } })
    fireEvent.compositionStart(search)
    fireEvent.change(search, { target: { value: 'ข้า' } })
    act(() => vi.advanceTimersByTime(350))
    expect(change).not.toHaveBeenCalled()
    fireEvent.compositionEnd(search, { target: { value: 'ข้าว' }, data: 'ข้าว' })
    unmount()
    act(() => vi.advanceTimersByTime(350))
    expect(change).not.toHaveBeenCalled()
  } finally {
    vi.useRealTimers()
  }
})

it('groups a pending search with a dropdown selection and restores its previous value on Back', async () => {
  const user = userEvent.setup()
  const { change } = open('/samples?search=Rice')
  const search = screen.getByRole('textbox', { name: /Search by sample ID/ })
  fireEvent.change(search, { target: { value: 'Maize' } })
  fireEvent.click(radio('Food or feed', 'Animal feed'))
  expect(change).toHaveBeenCalledExactlyOnceWith('search=Maize&food_feed_type=feed', false)
  expect(search).toHaveValue('Maize')
  await user.click(screen.getByRole('button', { name: 'Go back' }))
  expect(search).toHaveValue('Rice')
  expect(radio('Food or feed', 'All food / feed')).toBeChecked()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

it('preserves pending search text while clearing a different filter', () => {
  const { change } = open('/samples?region=Northern')
  const search = screen.getByRole('textbox', { name: /Search by sample ID/ })
  fireEvent.change(search, { target: { value: 'Rice' } })
  fireEvent.click(screen.getByRole('button', { name: 'Remove filter: Region Northern' }))
  expect(change).toHaveBeenCalledExactlyOnceWith('search=Rice', false)
  fireEvent.change(search, { target: { value: 'Maize' } })
  expect(fireEvent.keyDown(search, { key: 'Enter' })).toBe(false)
  expect(change).toHaveBeenLastCalledWith('search=Maize', true)
})

it('keeps the date draft editable until Enter, and clears an error only when its date filter changes', async () => {
  const user = userEvent.setup()
  const { change } = open('/samples?search=Rice&from=2026-05-01&to=2026-05-31')
  await user.click(screen.getByLabelText('01/05/2026 – 31/05/2026'))
  const from = screen.getByLabelText('Start date')
  const to = screen.getByLabelText('End date')
  await user.click(from)
  fireEvent.change(from, { target: { value: '01/06/2026' } })
  fireEvent.keyDown(from, { key: 'ArrowLeft' })
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(change).not.toHaveBeenCalled()
  expect(fireEvent.keyDown(from, { key: 'Enter' })).toBe(false)
  expect(from).toHaveAttribute('aria-invalid', 'true')
  expect(to).toHaveAccessibleDescription('Enter a valid collection date range.')

  await user.click(screen.getByRole('button', { name: /^Remove filter: Search / }))
  expect(from).toHaveAttribute('aria-invalid', 'true')
  expect(change).toHaveBeenLastCalledWith('from=2026-05-01&to=2026-05-31', false)
  await user.click(screen.getByRole('button', { name: /^Remove filter: Start date / }))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(change).toHaveBeenLastCalledWith('to=2026-05-31', false)
})

it('restores a prior form navigation on Back and accepts query links with unrelated navigation state', async () => {
  const user = userEvent.setup()
  const { change } = open('/samples?search=Rice')
  const search = screen.getByRole('textbox', { name: /Search by sample ID/ })
  fireEvent.click(radio('Food or feed', 'Food'))
  fireEvent.change(search, { target: { value: 'Maize' } })
  fireEvent.click(radio('Food or feed', 'Animal feed'))
  expect(change).toHaveBeenLastCalledWith('search=Maize&food_feed_type=feed', false)
  await user.click(screen.getByRole('button', { name: 'Go back' }))
  expect(search).toHaveValue('Rice')
  expect(radio('Food or feed', 'Food')).toBeChecked()
  await user.click(screen.getByRole('button', { name: 'Open external query' }))
  expect(search).toHaveValue('External')
  expect(radio('Food or feed', 'All food / feed')).toBeChecked()
})

it('rejects native invalid dates on blur and clears a date error when removing the end boundary', async () => {
  const user = userEvent.setup()
  const { change } = open('/samples?to=2026-05-31')
  await user.click(screen.getByLabelText('… – 31/05/2026'))
  const from = screen.getByLabelText<HTMLInputElement>('Start date')
  await user.click(from)
  fireEvent.change(from, { target: { value: '01/05/2026' } })
  from.setCustomValidity('Incomplete date')
  await user.click(screen.getByRole('textbox', { name: /Search by sample ID/ }))
  expect(change).not.toHaveBeenCalled()
  expect(from).toHaveAttribute('aria-invalid', 'true')
  from.setCustomValidity('')
  await user.click(screen.getByRole('button', { name: /^Remove filter: End date / }))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(change).toHaveBeenCalledExactlyOnceWith('', false)
})

it('preserves literal search text that happens to match an internal status', () => {
  open('/samples?search=completed&status=completed')
  expect(screen.getByText('Search: completed')).toBeVisible()
  expect(screen.getByText('Status: Completed')).toBeVisible()
})

it('clears filters while keeping sort and the chosen page size', async () => {
  const user = userEvent.setup()
  open('/samples?search=Rice&province=Bangkok&sort=sample_id_asc&page=3&page_size=50')
  const clear = screen.getByRole('link', { name: 'Clear filters' })
  expect(clear).toHaveAttribute('href', '/samples?sort=sample_id_asc&page_size=50')
  await user.click(clear)
  expect(screen.getByRole('textbox', { name: /Search by sample ID/ })).toHaveValue('')
  expect(screen.queryByText('Province: Bangkok')).not.toBeInTheDocument()
})

it('localizes the headings, labels and empty options in Thai', async () => {
  const user = userEvent.setup()
  render(<MemoryRouter initialEntries={['/samples']}><LocaleContext value={{ locale: 'th', setLocale: () => undefined }}>
    <SampleFilters criteria={new URLSearchParams()} options={ready} onChange={vi.fn()} />
  </LocaleContext></MemoryRouter>)
  expect(screen.getByRole('heading', { level: 2, name: 'ตัวกรองตัวอย่าง' })).toHaveClass('sr-only')
  await user.click(screen.getByLabelText('ช่วงวันที่'))
  expect(screen.getByLabelText('วันที่เริ่ม')).toBeVisible()
  expect(screen.getByLabelText('วันที่สิ้นสุด')).toBeVisible()
  expect(screen.getByRole('button', { name: 'เปิดปฏิทิน วันที่เริ่ม' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'เปิดปฏิทิน วันที่สิ้นสุด' })).toBeVisible()
  expect(trigger('ภูมิภาค: ทุกภูมิภาค')).toHaveTextContent('ทุกภูมิภาค')
  expect(trigger('ภูมิภาค: ทุกภูมิภาค')).toHaveAccessibleName('ภูมิภาค: ทุกภูมิภาค')
  expect(trigger('จังหวัด: ทุกจังหวัด')).toHaveTextContent('ทุกจังหวัด')
  expect(trigger('พันธุ์/ชนิดย่อย: ทุกพันธุ์')).toHaveTextContent('ทุกพันธุ์')
  expect(trigger('อาหารหรืออาหารสัตว์: อาหารและอาหารสัตว์ทั้งหมด')).toHaveTextContent('อาหารและอาหารสัตว์ทั้งหมด')
  expect(radio('อาหารหรืออาหารสัตว์', 'อาหารและอาหารสัตว์ทั้งหมด')).toBeChecked()
})

it('orders varieties case-insensitively', () => {
  open('/samples', { status: 'ready', locations, subTypes: ['rice', 'Maize', 'maize2', 'Cassava', 'barley'] })
  expect(pickerChoices('Variety')).toEqual(['barley', 'Cassava', 'Maize', 'maize2', 'rice'])
})

it('treats an incomplete typed date as invalid on blur and applies a calendar-picked date', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-05-20T05:00:00Z'))
  const user = userEvent.setup()
  const { change } = open('/samples')
  await user.click(screen.getByLabelText('Date range'))
  const from = screen.getByLabelText('Start date')
  await user.type(from, '0105')
  await user.tab()
  await user.tab()
  await user.click(screen.getByRole('textbox', { name: /Search by sample ID/ }))
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid collection date range.')
  expect(change).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Open calendar Start date' }))
  await user.click(screen.getByRole('button', { name: /^Friday, 1 May 2026/ }))
  expect(from).toHaveValue('01/05/2026')
  await user.click(screen.getByRole('textbox', { name: /Search by sample ID/ }))
  await user.type(from, '{Enter}')
  expect(change).toHaveBeenLastCalledWith('from=2026-05-01', false)
  vi.useRealTimers()
})

it.each([
  ['a press beside it', '01052026', (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('textbox', { name: /Search by sample ID/ }))],
  ['Escape', '01052026', (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}')],
  ['Escape on a day that does not exist', '31062026', (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}')],
])('still shows that the dates are wrong after %s has closed them', async (_way, end, leave) => {
  const user = userEvent.setup()
  const { change } = open('/samples')
  const dates = screen.getByLabelText('Date range')
  await user.click(dates)
  await user.type(screen.getByLabelText('Start date'), '31052026')
  await user.type(screen.getByLabelText('End date'), end)
  await leave(user)
  const details = dates.closest('details') as HTMLDetailsElement
  await waitFor(() => expect(details).not.toContainElement(screen.getByRole('alert')))
  expect(details).not.toHaveAttribute('open')
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid collection date range.')
  expect(screen.getByRole('alert').previousElementSibling).toHaveClass('samples-filter-bar')
  expect(change).not.toHaveBeenCalled()
  await user.click(dates)
  await waitFor(() => expect(details).toContainElement(screen.getByRole('alert')))
  expect(screen.getByLabelText('End date')).toHaveAccessibleDescription('Enter a valid collection date range.')
  await user.type(screen.getByLabelText('End date'), '{Control>}a{/Control}30062026{Enter}')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(change).toHaveBeenLastCalledWith('from=2026-05-31&to=2026-06-30', false)
})

it('clears the URL and the partial date text with one click on Clear filters', async () => {
  const user = userEvent.setup()
  open('/samples?from=2026-05-20')
  await user.click(screen.getByLabelText('20/05/2026 – …'))
  const to = screen.getByLabelText('End date')
  await user.type(to, '120')
  expect(to).toHaveValue('12/0')
  await user.click(screen.getByRole('link', { name: 'Clear filters' }))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.getByLabelText('Start date')).toHaveValue('')
  expect(screen.getByLabelText('End date')).toHaveValue('')
  expect(screen.queryByRole('link', { name: 'Clear filters' })).not.toBeInTheDocument()
})

it.each([
  { url: 'from=2026-05-20', summary: '20/05/2026 – …', removed: 'Start date', partial: 'End date' },
  { url: 'to=2026-05-20', summary: '… – 20/05/2026', removed: 'End date', partial: 'Start date' },
])('removes the $removed chip in one click while the $partial box holds partial text', async ({ url, summary, removed, partial }) => {
  const user = userEvent.setup()
  const { change } = open(`/samples?${url}`)
  await user.click(screen.getByLabelText(summary))
  await user.type(screen.getByLabelText(partial), '120')
  await user.click(screen.getByRole('button', { name: new RegExp(`^Remove filter: ${removed} `) }))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(change).toHaveBeenLastCalledWith('', false)
  expect(screen.getByLabelText(removed)).toHaveValue('')
  expect(screen.getByLabelText(partial)).toHaveValue('')
})

it('leaves an unfinished date alone when the chip of another filter goes', async () => {
  const user = userEvent.setup()
  const { change } = open('/samples?search=Rice&from=2026-05-20')
  await user.click(screen.getByLabelText('20/05/2026 – …'))
  await user.type(screen.getByLabelText('End date'), '120')
  await user.click(screen.getByRole('button', { name: /^Remove filter: Search / }))
  expect(change).toHaveBeenLastCalledWith('from=2026-05-20', false)
  expect(screen.getByLabelText('End date')).toHaveValue('12/0')
})

it.each([
  { removed: 'End date', edited: 'Start date', text: '01062026', applied: '01/05/2026', left: 'from=2026-05-01' },
  { removed: 'Start date', edited: 'End date', text: '30042026', applied: '31/05/2026', left: 'to=2026-05-31' },
])('puts the applied date back when the $removed chip goes while the $edited box holds a refused one', async ({ removed, edited, text, applied, left }) => {
  const user = userEvent.setup({ delay: null })
  const start = globalThis.setTimeout
  // The typed search never sends itself here, however slow the machine is.
  vi.spyOn(globalThis, 'setTimeout').mockImplementation((run, ms) => start(ms === 350 ? () => {} : run, ms))
  const { change } = open('/samples?from=2026-05-01&to=2026-05-31')
  await user.type(screen.getByRole('textbox', { name: /Search by sample ID/ }), 'LAB')
  await user.click(screen.getByLabelText('01/05/2026 – 31/05/2026'))
  const box = () => screen.getByLabelText(edited)
  await user.type(box(), `{Control>}a{/Control}${text}{Enter}`)
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid collection date range.')
  expect(change).not.toHaveBeenCalled()

  await user.click(screen.getByRole('button', { name: new RegExp(`^Remove filter: ${removed} `) }))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(change).toHaveBeenLastCalledWith(`search=LAB&${left}`, false)
  expect(screen.getByRole('textbox', { name: /Search by sample ID/ })).toHaveValue('LAB')
  expect(screen.getByLabelText(removed)).toHaveValue('')
  expect(box()).toHaveValue(applied)

  const calls = change.mock.calls.length
  await user.type(box(), '{Enter}')
  expect(change).toHaveBeenCalledTimes(calls)
})

it('drops partial date text when an external navigation resets the filters', async () => {
  const user = userEvent.setup()
  open('/samples')
  await user.click(screen.getByLabelText('Date range'))
  const to = screen.getByLabelText('End date')
  await user.type(to, '120')
  await user.click(screen.getByRole('button', { name: 'Open external query' }))
  expect(screen.getByLabelText('End date')).toHaveValue('')
})

it('offers the four fixed Sample type choices with translated words and raw codes in the address, chips and Clear filters', async () => {
  const user = userEvent.setup()
  const { change } = open('/samples?sample_type=market&page=3')
  const emptyTrigger = trigger('Sample type: Market')
  expect(emptyTrigger).toHaveAccessibleName('Sample type: Market')
  expect(pickerChoices('Sample type')).toEqual(['field', 'market', 'storage', 'export'])
  expect(box('Sample type', 'Field')).toHaveAttribute('value', 'field')
  expect(box('Sample type', 'Market')).toHaveAttribute('value', 'market')
  expect(box('Sample type', 'Storage')).toHaveAttribute('value', 'storage')
  expect(box('Sample type', 'Export')).toHaveAttribute('value', 'export')
  expect(screen.getByText('Sample type: Market')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Clear filters' })).toHaveAttribute('href', '/samples')

  await user.click(emptyTrigger)
  await user.click(box('Sample type', 'Field'))
  expect(change).toHaveBeenLastCalledWith('sample_type=field&sample_type=market', false)
  expect(trigger('Sample type 2: Field, Market')).toHaveAccessibleName('Sample type 2: Field, Market')
  expect(trigger('Sample type 2: Field, Market')).toHaveTextContent(/^Sample type 2$/)
  expect(screen.getByText('Sample type: Field')).toBeVisible()
  expect(screen.getByText('Sample type: Market')).toBeVisible()

  await user.click(screen.getByRole('button', { name: 'Remove filter: Sample type Market' }))
  expect(change).toHaveBeenLastCalledWith('sample_type=field', false)
  expect(box('Sample type', 'Field')).toBeChecked()
  expect(box('Sample type', 'Market')).not.toBeChecked()

  await user.click(screen.getByRole('link', { name: 'Clear filters' }))
  expect(screen.queryByRole('link', { name: 'Clear filters' })).not.toBeInTheDocument()
  expect(trigger('Sample type: All sample types')).toHaveAccessibleName('Sample type: All sample types')
})

it('labels the Sample type filter, list and chips in Thai while keeping English codes in the URL', async () => {
  const user = userEvent.setup()
  const change = vi.fn()
  function Page() {
    const [params, setParams] = useSearchParams()
    return <SampleFilters criteria={params} options={ready} onChange={(next, replace) => {
      change(next.toString(), replace)
      setParams(next, { replace })
    }} />
  }
  render(<MemoryRouter initialEntries={['/samples?sample_type=field']}><LocaleContext value={{ locale: 'th', setLocale: () => undefined }}>
    <Page />
  </LocaleContext></MemoryRouter>)
  const thaiTrigger = trigger('ประเภทตัวอย่าง: แปลงเพาะปลูก')
  expect(thaiTrigger).toHaveAccessibleName('ประเภทตัวอย่าง: แปลงเพาะปลูก')
  expect(thaiTrigger).toHaveTextContent('แปลงเพาะปลูก')
  expect(screen.getByText('ประเภทตัวอย่าง: แปลงเพาะปลูก')).toBeVisible()
  expect(box('ประเภทตัวอย่าง', 'ทุกประเภทตัวอย่าง')).not.toBeChecked()
  expect(box('ประเภทตัวอย่าง', 'แปลงเพาะปลูก')).toBeChecked()
  expect(box('ประเภทตัวอย่าง', 'ตลาด')).toHaveAttribute('value', 'market')
  expect(box('ประเภทตัวอย่าง', 'คลังเก็บ')).toHaveAttribute('value', 'storage')
  expect(box('ประเภทตัวอย่าง', 'ส่งออก')).toHaveAttribute('value', 'export')
  await user.click(thaiTrigger)
  await user.click(box('ประเภทตัวอย่าง', 'ตลาด'))
  expect(change).toHaveBeenCalledExactlyOnceWith('sample_type=field&sample_type=market', false)
  await user.click(screen.getByRole('button', { name: 'ลบตัวกรอง: ประเภทตัวอย่าง แปลงเพาะปลูก' }))
  expect(change).toHaveBeenLastCalledWith('sample_type=market', false)
})

it('keeps Sample type usable while locations load or fail and shows unknown codes safely', async () => {
  const user = userEvent.setup()
  const { change, unmount } = open('/samples', { status: 'pending' })
  expect(screen.getByRole('button', { name: 'Region: All regions' })).toBeDisabled()
  const pendingTrigger = screen.getByLabelText('Sample type: All sample types')
  expect(pendingTrigger).toBeEnabled()
  await user.click(pendingTrigger)
  expect(box('Sample type', 'Storage')).toBeEnabled()
  await user.click(box('Sample type', 'Storage'))
  expect(change).toHaveBeenCalledExactlyOnceWith('sample_type=storage', false)
  unmount()

  const failed = open('/samples?sample_type=legacy_code', { status: 'error', retry: vi.fn() })
  expect(screen.getByText('Could not load locations.')).toBeVisible()
  expect(trigger('Sample type: legacy_code')).toBeInTheDocument()
  expect(box('Sample type', 'legacy_code')).toBeChecked()
  expect(box('Sample type', 'Export')).toBeEnabled()
  await user.click(screen.getByRole('button', { name: 'Remove filter: Sample type legacy_code' }))
  expect(failed.change).toHaveBeenLastCalledWith('', false)
})

it('offers Recorded by me, puts it in the URL and removes it from the chip', async () => {
  const user = userEvent.setup()
  const { change } = open('/samples')
  const recorded = trigger('Recorded by: All recorders')
  await user.click(recorded)
  expect(group('Recorded by').getAllByRole('radio').map((input) => input.getAttribute('value'))).toEqual(['', 'me'])
  await user.click(screen.getByText('Recorded by me', { selector: 'label' }))
  expect(recorded).toHaveAccessibleName('Recorded by: Recorded by me')
  expect(recorded.closest('details')).not.toHaveAttribute('open')
  expect(recorded).toHaveFocus()
  expect(change).toHaveBeenCalledExactlyOnceWith('recorded_by=me', false)
  expect(screen.getByText('Recorded by: Me')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Remove filter: Recorded by Me' }))
  expect(change).toHaveBeenLastCalledWith('', false)
})

it('keeps the Sample type popover open while ticking and closes on Escape back to its updated trigger', async () => {
  const user = userEvent.setup()
  const { change } = open('/samples')
  const summary = trigger('Sample type: All sample types')
  await user.click(summary)
  const details = summary.closest('details')
  await waitFor(() => expect(details).toHaveAttribute('open'))
  await user.click(box('Sample type', 'Field'))
  expect(change).toHaveBeenLastCalledWith('sample_type=field', false)
  expect(details).toHaveAttribute('open')
  await user.keyboard('{Escape}')
  expect(details).not.toHaveAttribute('open')
  expect(trigger('Sample type: Field')).toHaveFocus()
  expect(trigger('Sample type: Field')).toHaveAccessibleName('Sample type: Field')
})
