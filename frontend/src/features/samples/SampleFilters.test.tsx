import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useNavigate, useSearchParams } from 'react-router'
import { expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { SampleFilters } from './SampleFilters'

const locations = [
  { region: 'Northern', province: 'Chiang Rai' },
  { region: 'Central', province: 'Bangkok' },
  { region: 'Northern', province: 'Chiang Mai' },
  { region: 'Central', province: '' },
  { region: 'Northern', province: 'Chiang Mai' },
  { region: '', province: 'Unknown region' },
]
const ready = { status: 'ready', locations } as const

function pickerChoices(picker: HTMLElement): string[] {
  if (!(picker instanceof HTMLSelectElement)) throw new Error('Missing options for the location picker')
  return Array.from(picker.options, (option) => option.value).filter(Boolean)
}

function open(initial: string, options: Parameters<typeof SampleFilters>[0]['options'] = ready, expanded = true) {
  const change = vi.fn()
  function FormRoute() {
    const [params, setParams] = useSearchParams()
    const navigate = useNavigate()
    return <>
      <SampleFilters criteria={params} options={options} onChange={(next, replace) => {
        change(next.toString(), replace)
        setParams(next, { replace, state: { sampleFilterUpdate: true } })
      }} />
      <button type="button" onClick={() => navigate(-1)}>Go back</button>
      <button type="button" onClick={() => navigate(1)}>Go forward</button>
      <button type="button" onClick={() => navigate('?search=External', { state: { origin: 'link' } })}>Open external query</button>
    </>
  }
  const view = render(<MemoryRouter initialEntries={[initial]}><LocaleProvider><FormRoute /></LocaleProvider></MemoryRouter>)
  if (expanded) fireEvent.click(screen.getByRole('button', { name: /^Filters/ }))
  return { change, ...view }
}

it('waits while typing, applies with Enter, normalizes values and preserves focus and sort', async () => {
  // No per-key delay: under a loaded full-suite run, paced typing could outlast the debounce and commit mid-word.
  const user = userEvent.setup({ delay: null })
  const { change } = open('/samples?sort=sample_id_asc&page=3')
  expect(screen.queryByRole('button', { name: 'Apply filters' })).not.toBeInTheDocument()
  const search = screen.getByRole('textbox', { name: /Search by sample ID/ })
  const filters = within(screen.getByRole('region', { name: 'Surveillance filters' }))
  expect(filters.queryByText('8')).not.toBeInTheDocument()
  expect(filters.queryByText('0')).not.toBeInTheDocument()
  expect(screen.getByLabelText('Collected from')).toHaveValue('')
  expect(screen.getByLabelText('Collected through')).toHaveValue('')
  await user.type(search, ' Rice ')
  expect(change).not.toHaveBeenCalled()
  await waitFor(() => expect(change).toHaveBeenCalledExactlyOnceWith('search=Rice&sort=sample_id_asc', true))
  expect(search).toHaveFocus()
  expect(await screen.findByRole('link', { name: 'Clear filters' })).toHaveAttribute('href', '/samples?sort=sample_id_asc')
  const commodity = screen.getByRole('textbox', { name: 'Commodity' })
  await user.type(commodity, 'Maize{Enter}')
  expect(change).toHaveBeenLastCalledWith('search=Rice&sub_type=Maize&sort=sample_id_asc', true)
  expect(commodity).toHaveFocus()
  await user.keyboard('{Enter}')
  expect(change).toHaveBeenCalledTimes(2)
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
  const from = screen.getByLabelText('Collected from')
  const to = screen.getByLabelText('Collected through')
  await user.click(from)
  fireEvent.change(from, { target: { value: '2026-06-01' } })
  await user.click(to)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  await user.keyboard('{Enter}')
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid collection date range.')
  expect(change).not.toHaveBeenCalled()
  await user.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'completed')
  expect(change).toHaveBeenLastCalledWith('status=completed&from=2026-05-01&to=2026-05-20', false)
  expect(from).toHaveValue('2026-06-01')
  await user.click(to)
  fireEvent.change(to, { target: { value: '' } })
  await user.tab()
  expect(change).toHaveBeenLastCalledWith('status=completed&from=2026-06-01', false)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Remove filter: Collected from' }))
  expect(change).toHaveBeenLastCalledWith('status=completed', false)
})

it('supports composition in commodity and commits other selections without sending half-written text', async () => {
  const { change } = open('/samples')
  const commodity = screen.getByRole('textbox', { name: 'Commodity' })
  fireEvent.compositionStart(commodity)
  fireEvent.change(commodity, { target: { value: 'ข้า' } })
  fireEvent.change(screen.getByRole('combobox', { name: 'Status' }), { target: { value: 'pending' } })
  expect(change).toHaveBeenCalledExactlyOnceWith('status=pending', false)
  fireEvent.compositionEnd(commodity, { data: 'ข้าวโพด', target: { value: 'ข้าวโพด' } })
  await waitFor(() => expect(change).toHaveBeenLastCalledWith('sub_type=%E0%B8%82%E0%B9%89%E0%B8%B2%E0%B8%A7%E0%B9%82%E0%B8%9E%E0%B8%94&status=pending', true))
})

it('limits provinces by region, clears an incompatible selection in one navigation, and restores history', async () => {
  const user = userEvent.setup()
  const { change } = open('/samples?province=Bangkok&sort=sample_id_asc&page=2')
  const region = screen.getByRole('combobox', { name: 'Region' })
  const province = screen.getByRole('combobox', { name: 'Province' })
  expect(province).toHaveValue('Bangkok')
  expect(pickerChoices(region)).toEqual(['Central', 'Northern'])
  expect(pickerChoices(province)).toEqual(['Bangkok', 'Chiang Mai', 'Chiang Rai', 'Unknown region'])
  await user.selectOptions(region, 'Northern')
  expect(change).toHaveBeenCalledExactlyOnceWith('region=Northern&sort=sample_id_asc', false)
  expect(province).toHaveValue('')
  expect(screen.getByRole('status')).toHaveTextContent('The selected province was cleared')
  expect(pickerChoices(province)).toEqual(['Chiang Mai', 'Chiang Rai'])
  await user.selectOptions(province, 'Chiang Mai')
  expect(change).toHaveBeenLastCalledWith('region=Northern&province=Chiang+Mai&sort=sample_id_asc', false)
  expect(pickerChoices(province)).not.toContain('Bangkok')
  expect(province).toHaveValue('Chiang Mai')
  await user.click(screen.getByRole('button', { name: 'Go back' }))
  expect(province).toHaveValue('')
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Go forward' }))
  expect(province).toHaveValue('Chiang Mai')
  await user.selectOptions(region, '')
  expect(change).toHaveBeenLastCalledWith('province=Chiang+Mai&sort=sample_id_asc', false)
})

it('keeps legacy values removable, localizes chips, and preserves sort when removing filters', async () => {
  const user = userEvent.setup()
  const { change } = open('/samples?region=Old&province=Bangkok&food_feed_type=feed&status=flagged&sort=sample_id_asc')
  expect(screen.getByRole('combobox', { name: 'Food or feed' })).toHaveValue('feed')
  expect(screen.getByRole('combobox', { name: 'Status' })).toHaveValue('flagged')
  expect(screen.queryByText('Loading locations…')).not.toBeInTheDocument()
  expect(screen.getByText('Status: Flagged')).toBeVisible()
  expect(screen.getByText('Food or feed: Animal feed')).toBeVisible()
  expect(screen.getByText('Region: Old')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Clear filters' })).toHaveAttribute('href', '/samples?sort=sample_id_asc')
  await user.click(screen.getByRole('button', { name: 'Remove filter: Region' }))
  expect(change).toHaveBeenLastCalledWith('province=Bangkok&food_feed_type=feed&status=flagged&sort=sample_id_asc', false)
  await user.click(screen.getByRole('button', { name: 'Remove filter: Province' }))
  await user.click(screen.getByRole('button', { name: 'Remove filter: Food or feed' }))
  await user.click(screen.getByRole('button', { name: 'Remove filter: Status' }))
  expect(change).toHaveBeenLastCalledWith('sort=sample_id_asc', false)
  expect(screen.queryByText('Active filters:')).not.toBeInTheDocument()
})

it('lets other filters work while geography is unavailable and retries it independently', async () => {
  const user = userEvent.setup()
  const retry = vi.fn()
  const { change, unmount } = open('/samples?food_feed_type=unknown&status=custom', { status: 'error', retry })
  expect(screen.getByRole('combobox', { name: 'Province' })).toBeDisabled()
  expect(screen.getByText('Food or feed: unknown')).toBeVisible()
  expect(screen.getByText('Status: custom')).toBeVisible()
  await user.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Retry loading locations' }))
  expect(retry).toHaveBeenCalledOnce()
  expect(change).not.toHaveBeenCalled()
  unmount()
  const pending = open('/samples', { status: 'pending' })
  expect(screen.getByText('Loading locations…')).toBeVisible()
  expect(screen.getByRole('combobox', { name: 'Region' })).toBeDisabled()
  await user.selectOptions(screen.getByRole('combobox', { name: 'Food or feed' }), 'food')
  expect(pending.change).toHaveBeenCalledExactlyOnceWith('food_feed_type=food', false)
})

it('discards a pending search when navigating back', () => {
  vi.useFakeTimers()
  try {
    const { change } = open('/samples')
    fireEvent.change(screen.getByRole('combobox', { name: 'Status' }), { target: { value: 'completed' } })
    const search = screen.getByRole('textbox', { name: /Search by sample ID/ })
    fireEvent.change(search, { target: { value: 'Rice' } })
    fireEvent.click(screen.getByRole('button', { name: 'Go back' }))
    expect(search).toHaveValue('')
    act(() => vi.advanceTimersByTime(350))
    expect(change).toHaveBeenCalledExactlyOnceWith('status=completed', false)
  } finally {
    vi.useRealTimers()
  }
})

it('restores every editable value from a deep link and updates control text when chips are removed', async () => {
  const user = userEvent.setup()
  const { change } = open('/samples?search=Rice&sub_type=Maize&from=2026-05-01&to=2026-05-06')
  const search = screen.getByRole('textbox', { name: /Search by sample ID/ })
  const commodity = screen.getByRole('textbox', { name: 'Commodity' })
  const from = screen.getByLabelText('Collected from')
  const to = screen.getByLabelText('Collected through')
  expect(search).toHaveValue('Rice')
  expect(commodity).toHaveValue('Maize')
  expect(from).toHaveValue('2026-05-01')
  expect(to).toHaveValue('2026-05-06')

  await user.click(screen.getByRole('button', { name: 'Remove filter: Collected through' }))
  expect(to).toHaveValue('')
  expect(from).toHaveValue('2026-05-01')
  expect(commodity).toHaveValue('Maize')
  expect(search).toHaveValue('Rice')
  expect(from).toHaveAttribute('aria-invalid', 'false')
  expect(change).toHaveBeenLastCalledWith('search=Rice&sub_type=Maize&from=2026-05-01', false)

  await user.click(screen.getByRole('button', { name: 'Remove filter: Search' }))
  expect(search).toHaveValue('')
  expect(commodity).toHaveValue('Maize')
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

it('keeps a valid province and does not notify when it was already empty', async () => {
  const user = userEvent.setup()
  const { change } = open('/samples?province=Chiang+Mai')
  const region = screen.getByRole('combobox', { name: 'Region' })
  const province = screen.getByRole('combobox', { name: 'Province' })
  await user.selectOptions(region, 'Northern')
  expect(change).toHaveBeenCalledExactlyOnceWith('region=Northern&province=Chiang+Mai', false)
  expect(province).toHaveValue('Chiang Mai')
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Remove filter: Province' }))
  await user.selectOptions(region, '')
  await user.selectOptions(region, 'Northern')
  expect(change).toHaveBeenLastCalledWith('region=Northern', false)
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
  const status = screen.getByRole('combobox', { name: 'Status' })
  fireEvent.change(search, { target: { value: 'Maize' } })
  fireEvent.change(status, { target: { value: 'completed' } })
  expect(change).toHaveBeenCalledExactlyOnceWith('search=Maize&status=completed', false)
  expect(search).toHaveValue('Maize')
  await user.click(screen.getByRole('button', { name: 'Go back' }))
  expect(search).toHaveValue('Rice')
  expect(status).toHaveValue('')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

it('preserves pending search text while clearing a different filter', () => {
  const { change } = open('/samples?region=Northern')
  const search = screen.getByRole('textbox', { name: /Search by sample ID/ })
  fireEvent.change(search, { target: { value: 'Rice' } })
  fireEvent.click(screen.getByRole('button', { name: 'Remove filter: Region' }))
  expect(change).toHaveBeenCalledExactlyOnceWith('search=Rice', false)
  fireEvent.change(search, { target: { value: 'Maize' } })
  expect(fireEvent.keyDown(search, { key: 'Enter' })).toBe(false)
  expect(change).toHaveBeenLastCalledWith('search=Maize', true)
})

it('keeps the date draft editable until Enter, and clears an error only when its date filter changes', async () => {
  const user = userEvent.setup()
  const { change } = open('/samples?search=Rice&from=2026-05-01&to=2026-05-31')
  const from = screen.getByLabelText('Collected from')
  const to = screen.getByLabelText('Collected through')
  await user.click(from)
  fireEvent.change(from, { target: { value: '2026-06-01' } })
  fireEvent.keyDown(from, { key: 'ArrowLeft' })
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(change).not.toHaveBeenCalled()
  expect(fireEvent.keyDown(from, { key: 'Enter' })).toBe(false)
  expect(from).toHaveAttribute('aria-invalid', 'true')
  expect(to).toHaveAccessibleDescription('Enter a valid collection date range.')

  await user.click(screen.getByRole('button', { name: 'Remove filter: Search' }))
  expect(from).toHaveAttribute('aria-invalid', 'true')
  expect(change).toHaveBeenLastCalledWith('from=2026-05-01&to=2026-05-31', false)
  await user.click(screen.getByRole('button', { name: 'Remove filter: Collected from' }))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(change).toHaveBeenLastCalledWith('to=2026-05-31', false)
})

it('restores a prior form navigation on Back and accepts query links with unrelated navigation state', async () => {
  const user = userEvent.setup()
  const { change } = open('/samples?search=Rice')
  const search = screen.getByRole('textbox', { name: /Search by sample ID/ })
  const status = screen.getByRole('combobox', { name: 'Status' })
  fireEvent.change(status, { target: { value: 'pending' } })
  fireEvent.change(search, { target: { value: 'Maize' } })
  fireEvent.change(status, { target: { value: 'completed' } })
  expect(change).toHaveBeenLastCalledWith('search=Maize&status=completed', false)
  await user.click(screen.getByRole('button', { name: 'Go back' }))
  expect(search).toHaveValue('Rice')
  expect(status).toHaveValue('pending')
  await user.click(screen.getByRole('button', { name: 'Open external query' }))
  expect(search).toHaveValue('External')
  expect(status).toHaveValue('')
})

it('rejects native invalid dates on blur and clears a date error when removing the end boundary', async () => {
  const user = userEvent.setup()
  const { change } = open('/samples?to=2026-05-31')
  const from = screen.getByLabelText<HTMLInputElement>('Collected from')
  await user.click(from)
  fireEvent.change(from, { target: { value: '2026-05-01' } })
  from.setCustomValidity('Incomplete date')
  await user.click(screen.getByRole('textbox', { name: /Search by sample ID/ }))
  expect(change).not.toHaveBeenCalled()
  expect(from).toHaveAttribute('aria-invalid', 'true')
  from.setCustomValidity('')
  await user.click(screen.getByRole('button', { name: 'Remove filter: Collected through' }))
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

it('shows the filter count when collapsed and opens both location selectors together', async () => {
  const user = userEvent.setup()
  open('/samples?region=Northern&search=Rice', ready, false)
  const toggle = screen.getByRole('button', { name: 'Filters 1' })
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('combobox', { name: 'Region' })).not.toBeInTheDocument()
  await user.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('combobox', { name: 'Region' })).toHaveValue('Northern')
  await user.selectOptions(screen.getByRole('combobox', { name: 'Province' }), 'Chiang Mai')
  expect(toggle).toHaveAccessibleName('Filters 2')
  await user.click(toggle)
  expect(screen.queryByRole('combobox', { name: 'Province' })).not.toBeInTheDocument()
  expect(screen.getByText('Province: Chiang Mai')).toBeVisible()
  await user.click(screen.getByRole('link', { name: 'Clear filters' }))
  expect(toggle).toHaveAccessibleName('Filters')
  expect(screen.queryByRole('link', { name: 'Clear filters' })).not.toBeInTheDocument()
})
