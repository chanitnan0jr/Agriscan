import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import { SampleForm, type FormFailure } from './SampleForm'
import type { SampleDetail } from './samplesApi'
import { emptySampleValues, storedResults, valuesFromDetail, type SampleFormValues, type StoredResult, type ToxinState } from './sampleWrite'

const toxins: ToxinState = {
  kind: 'ready', toxins: [
    { code: 'AFB1', label: 'Aflatoxin B1', family: 'aflatoxin' }, { code: 'AFB2', label: 'Aflatoxin B2', family: 'aflatoxin' },
    { code: 'DON', label: 'Deoxynivalenol', family: 'trichothecene' }, { code: 'OTA', label: 'Ochratoxin A', family: 'ochratoxin' },
    { code: 'ZEA', label: 'Zearalenone', family: 'other' },
  ],
}
const options = {
  provinces: [
    { province: 'Ang Thong', province_th: 'อ่างทอง', region: 'Central', districts: [] },
    { province: 'Bangkok', province_th: 'กรุงเทพมหานคร', region: 'Central', districts: ['Chatuchak', 'Dusit'] },
    { province: 'Nonthaburi', province_th: 'นนทบุรี', region: 'Central', districts: ['Dusit', 'Bang Yai'] },
    { province: 'Chiang Mai', province_th: 'เชียงใหม่', region: 'Northern', districts: ['Mueang Chiang Mai'] },
    { province: 'Trat', province_th: 'ตราด', region: 'Eastern', districts: [] },
  ],
  subTypes: ['Rice', 'Maize'],
}
const detailRecord: SampleDetail = {
  sample_id: 'RIC-2026-001', sub_type: 'Rice', province: 'Bangkok', region: 'Central', district: 'Chatuchak', food_feed_type: 'food',
  collection_date: '2026-03-04', received_at: '2026-05-01T00:00:00Z', status: 'completed', tested_toxin_count: 2, positive_toxin_count: 1,
  screening_result: 'positive', additional_info: 'cold', purpose: 'research', sample_type: 'field', processing_type: 'raw',
  collected_by: 'Somchai', recorded_by_id: 7, recorded_by_name: 'Researcher A', updated_at: '2026-05-02T00:00:00.123456Z',
  process_logs: [{ state: 'registered', test_id: '', notes: '', conducted_by: 'Dr A', performed_by: '', created_at: '2026-05-01T03:00:00Z' }],
  mycotoxin_results: [
    { toxin_code: 'AFB1', label: 'Aflatoxin B1', value: '0.00001', is_below_lod: false, unit: 'ug_kg', updated_at: '2026-05-02T00:00:00Z' },
    { toxin_code: 'DON', label: 'Deoxynivalenol', value: '0', is_below_lod: true, unit: 'ug_kg', updated_at: '2026-05-02T00:00:00Z' },
  ],
}
const detail = valuesFromDetail(detailRecord)

// jsdom has no scrollIntoView.
const scrollIntoView = vi.fn()
beforeEach(() => {
  scrollIntoView.mockClear()
  Element.prototype.scrollIntoView = scrollIntoView
})

function renderForm({ mode = 'create', initial = emptySampleValues, failure = null, pending = false, locale = 'en', toxinState = toxins, stored, focusResults }: {
  mode?: 'create' | 'edit'; initial?: SampleFormValues; failure?: FormFailure | null; pending?: boolean; locale?: Locale
  toxinState?: ToxinState; stored?: readonly StoredResult[]; focusResults?: boolean
} = {}) {
  const handlers = { onSubmit: vi.fn(), onReload: vi.fn(), onRetryOptions: vi.fn(), onSignIn: vi.fn() }
  type Next = { failure?: FormFailure | null; pending?: boolean; toxinState?: ToxinState; locale?: Locale; focusResults?: boolean }
  const ui = (next: Next) => (
    <MemoryRouter>
      <LocaleContext value={{ locale: next.locale ?? locale, setLocale: () => undefined }}>
        <SampleForm mode={mode} initial={initial} {...(stored ? { stored } : {})} updatedAt={mode === 'edit' ? 'v1' : ''}
          options={{ ...options, toxins: next.toxinState ?? toxinState }} {...((next.focusResults ?? focusResults) ? { focusResults: true } : {})}
          pending={next.pending ?? pending} failure={next.failure === undefined ? failure : next.failure} cancelTo="/samples/detail?sample_id=A" {...handlers} />
      </LocaleContext>
    </MemoryRouter>
  )
  const view = render(ui({}))
  return { ...handlers, rerender: (next: Next) => view.rerender(ui(next)) }
}

async function fillRequired(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/^Commodity/), 'Rice')
  await user.selectOptions(screen.getByLabelText(/^Province/), 'Bangkok')
  await user.type(screen.getByLabelText(/^District/), 'Muang')
}

afterEach(() => vi.restoreAllMocks())

function saveBar() {
  return screen.getByRole('region', { name: 'Save sample' })
}

function regionOutput() {
  const field = screen.getByLabelText(/^Province|^จังหวัด/).parentElement
  if (!field) throw new Error('Province field container missing')
  return within(field).getByRole('status')
}

function toxinGridOf(input: HTMLElement) {
  const grid = input.parentElement?.parentElement?.parentElement
  if (!grid) throw new Error('Toxin grid missing')
  return grid
}

it('renders the create form with required markers, exact-decimal toxin inputs, and an optional district-required rule', () => {
  renderForm()
  const form = screen.getByRole('form', { name: 'Add sample' })
  for (const name of [/^Commodity/, /^Province/, /^District/]) {
    expect(within(form).getByLabelText(name)).toHaveAttribute('aria-required', 'true')
  }
  const province = screen.getByLabelText(/^Province/)
  expect(province).toHaveAccessibleName(/^Province\s*\(required\)$/)
  expect(province).not.toHaveAccessibleName(/Region/)
  expect(province).toHaveAccessibleDescription('The region is set automatically from the province.')
  expect(regionOutput().tagName).toBe('OUTPUT')
  expect(regionOutput()).toBeEmptyDOMElement()
  expect(screen.queryByLabelText('Region')).not.toBeInTheDocument()
  expect(screen.getByLabelText(/^Commodity/)).toHaveAccessibleName(/^Commodity \/ sub-type.*\(required\)$/)
  expect(screen.getByLabelText('Sample ID')).not.toHaveAttribute('aria-required')
  expect(screen.getByLabelText('Sample ID')).toBeEnabled()
  expect(screen.getByText('Leave blank to generate one automatically. IDs cannot start with TEST-.')).toBeVisible()
  expect(screen.queryByLabelText('Status')).not.toBeInTheDocument()
  expect(screen.getAllByRole('textbox', { name: /\(.+\)$/ }).filter((input) => input.getAttribute('name')?.startsWith('toxin-'))).toHaveLength(5)
  const afb1 = screen.getByLabelText('Aflatoxin B1 (AFB1)')
  expect(afb1).toHaveAttribute('inputmode', 'decimal')
  expect(afb1).toHaveAttribute('placeholder', 'e.g. 0.00001')
  expect(screen.getByText(/Enter a number, <LOD or ND\. Leave blank to skip a toxin\./)).toBeVisible()
  expect(screen.getByLabelText('Collection date')).toHaveValue('')
  expect(screen.getByText('Leave empty if unknown. It is never filled in automatically.')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Create sample' })).toBeEnabled()
  expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', '/samples/detail?sample_id=A')
})

it('gives the results section the focus when asked, and scrolls to it again when the toxins make the page longer', async () => {
  const { rerender } = renderForm({ mode: 'edit', initial: detail, focusResults: true, toxinState: { kind: 'loading' } })
  const results = screen.getByRole('region', { name: 'Mycotoxin results' })
  expect(results).toHaveAttribute('id', 'results')
  await waitFor(() => expect(results).toHaveFocus())
  expect(scrollIntoView.mock.contexts).toEqual([results])
  rerender({ toxinState: toxins })
  expect(results).toHaveFocus()
  expect(scrollIntoView.mock.contexts).toEqual([results, results])
})

it('leaves the page where it is when the user is in a field by the time the toxins arrive', async () => {
  const user = userEvent.setup()
  const { rerender } = renderForm({ mode: 'edit', initial: detail, focusResults: true, toxinState: { kind: 'loading' } })
  await waitFor(() => expect(scrollIntoView).toHaveBeenCalledOnce())
  await user.click(screen.getByLabelText('Notes'))
  rerender({ toxinState: toxins })
  expect(screen.getByLabelText('Notes')).toHaveFocus()
  rerender({ toxinState: toxins, locale: 'th' })
  expect(screen.getByLabelText('หมายเหตุ')).toHaveFocus()
  expect(scrollIntoView).toHaveBeenCalledOnce()
})

it('neither moves the focus nor scrolls while the results are not asked for, or no longer', async () => {
  const { rerender } = renderForm({ mode: 'edit', initial: detail, focusResults: true, toxinState: { kind: 'loading' } })
  rerender({ toxinState: toxins, focusResults: false })
  await act(() => new Promise((resolve) => { setTimeout(resolve) }))
  expect(document.body).toHaveFocus()
  expect(scrollIntoView).not.toHaveBeenCalled()
  rerender({ toxinState: toxins, focusResults: true })
  await waitFor(() => expect(screen.getByRole('region', { name: 'Mycotoxin results' })).toHaveFocus())
  expect(scrollIntoView).toHaveBeenCalledOnce()
})

it('blocks an incomplete create locally, names every missing field, and clears nothing the user typed', async () => {
  const user = userEvent.setup()
  const { onSubmit } = renderForm()
  await user.type(screen.getByLabelText('Sample ID'), 'test-1')
  await user.type(screen.getByLabelText('Aflatoxin B1 (AFB1)'), '0.00001')
  await user.click(screen.getByRole('button', { name: 'Create sample' }))
  expect(onSubmit).not.toHaveBeenCalled()
  const alert = screen.getByRole('alert')
  expect(within(alert).getByText('Check these fields before saving')).toBeVisible()
  expect(within(alert).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    'Sample ID: Sample IDs cannot start with TEST-.', 'Commodity / sub-type: This field is required.',
    'Province: This field is required.', 'District: This field is required.',
  ])
  expect(screen.getByLabelText(/^Province/)).toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByLabelText(/^Province/)).toHaveAccessibleDescription('The region is set automatically from the province. This field is required.')
  expect(screen.queryByLabelText('Region')).not.toBeInTheDocument()
  expect(screen.getByLabelText('Aflatoxin B1 (AFB1)')).toHaveValue('0.00001')
})

it('submits exactly what was typed: strings only, decimals and below-LOD markers untouched, no auto date', async () => {
  const user = userEvent.setup()
  const { onSubmit } = renderForm()
  await fillRequired(user)
  await user.type(screen.getByLabelText('Aflatoxin B1 (AFB1)'), '0.00001')
  await user.type(screen.getByLabelText('Deoxynivalenol (DON)'), '<LOD')
  await user.type(screen.getByLabelText('Ochratoxin A (OTA)'), '0')
  await user.selectOptions(screen.getByLabelText('Purpose'), 'customer')
  await user.type(screen.getByLabelText('Notes'), 'Stored dry')
  await user.type(screen.getByLabelText('Collected by'), 'Somchai')
  await user.click(screen.getByRole('button', { name: 'Create sample' }))
  expect(onSubmit).toHaveBeenCalledOnce()
  expect(onSubmit).toHaveBeenCalledWith({
    sub_type: 'Rice', region: 'Central', province: 'Bangkok', district: 'Muang', purpose: 'customer', additional_info: 'Stored dry',
    collected_by: 'Somchai',
    mycotoxin_results: { AFB1: '0.00001', DON: '<LOD', OTA: '0' },
  })
})

it('sends the collection date only when the user types one', async () => {
  const user = userEvent.setup()
  const { onSubmit } = renderForm()
  await fillRequired(user)
  await user.type(screen.getByLabelText('Collection date'), '04032026')
  await user.click(screen.getByRole('button', { name: 'Create sample' }))
  expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ collection_date: '2026-03-04' }))
})

it('offers sub-type suggestions, and the district list of the chosen province only', async () => {
  const user = userEvent.setup()
  renderForm()
  const optionsOf = (field: RegExp) => {
    const list = screen.getByLabelText(field).getAttribute('list')
    return [...document.querySelectorAll(`datalist[id="${list}"] option`)].map((option) => option.getAttribute('value'))
  }
  expect(optionsOf(/^Commodity/)).toEqual(['Rice', 'Maize'])
  expect(screen.getByLabelText(/^District/)).not.toHaveAttribute('list')
  await user.selectOptions(screen.getByLabelText(/^Province/), 'Bangkok')
  expect(optionsOf(/^District/)).toEqual(['Chatuchak', 'Dusit'])
  await user.selectOptions(screen.getByLabelText(/^Province/), 'Trat')
  expect(screen.getByLabelText(/^District/)).not.toHaveAttribute('list')
})

it('groups the province select by region in catalog order, with a required placeholder', () => {
  renderForm()
  const select = screen.getByLabelText(/^Province/)
  expect(select.tagName).toBe('SELECT')
  expect(select).toHaveAttribute('aria-required', 'true')
  expect(select).toHaveValue('')
  expect(within(select).getAllByRole('option').map((option) => option.textContent)).toEqual([
    'Choose a province', 'Ang Thong', 'Bangkok', 'Nonthaburi', 'Chiang Mai', 'Trat',
  ])
  expect(within(select).getAllByRole('group').map((group) => [group.getAttribute('label'), within(group).getAllByRole('option').length]))
    .toEqual([['Central', 3], ['Northern', 1], ['Eastern', 1]])
})

it('shows Thai names followed by the English ones in brackets, in Thai alphabetical order within a region', async () => {
  const user = userEvent.setup()
  renderForm({ locale: 'th' })
  const select = screen.getByLabelText(/^จังหวัด/)
  expect(within(select).getAllByRole('option').map((option) => option.textContent)).toEqual([
    'เลือกจังหวัด', 'กรุงเทพมหานคร (Bangkok)', 'นนทบุรี (Nonthaburi)', 'อ่างทอง (Ang Thong)', 'เชียงใหม่ (Chiang Mai)', 'ตราด (Trat)',
  ])
  expect(within(select).getAllByRole('group').map((group) => group.getAttribute('label')))
    .toEqual(['ภาคกลาง (Central)', 'ภาคเหนือ (Northern)', 'ภาคตะวันออก (Eastern)'])
  await user.selectOptions(select, 'เชียงใหม่ (Chiang Mai)')
  expect(regionOutput()).toHaveTextContent('ภูมิภาค: ภาคเหนือ (Northern)')
  expect(within(regionOutput()).getByText('ภูมิภาค: ภาคเหนือ (Northern)')).toHaveClass('ws-badge')
  expect(screen.queryByLabelText('ภูมิภาค')).not.toBeInTheDocument()
})

it('shows the region as a badge beside the province label following the province, and submits the English catalog names', async () => {
  const user = userEvent.setup()
  const { onSubmit } = renderForm()
  const region = regionOutput()
  expect(region).toHaveClass('sample-region-output')
  expect(region).toBeEmptyDOMElement()
  await user.selectOptions(screen.getByLabelText(/^Province/), 'Chiang Mai')
  expect(within(region).getByText('Region: Northern')).toHaveClass('ws-badge')
  expect(region).toHaveTextContent('Region: Northern')
  expect(screen.getByLabelText(/^Province/)).toHaveAccessibleName(/^Province\s*\(required\)$/)
  await user.selectOptions(screen.getByLabelText(/^Province/), 'Nonthaburi')
  expect(region).toHaveTextContent('Region: Central')
  await user.selectOptions(screen.getByLabelText(/^Province/), 'Choose a province')
  expect(region).toBeEmptyDOMElement()
  await user.selectOptions(screen.getByLabelText(/^Province/), 'Chiang Mai')
  await user.type(screen.getByLabelText(/^Commodity/), 'Rice')
  await user.type(screen.getByLabelText(/^District/), 'Fang')
  await user.click(screen.getByRole('button', { name: 'Create sample' }))
  expect(onSubmit).toHaveBeenCalledExactlyOnceWith({ sub_type: 'Rice', region: 'Northern', province: 'Chiang Mai', district: 'Fang' })
})

it('clears a district picked from the old province, but keeps one the user typed', async () => {
  const user = userEvent.setup()
  renderForm({ mode: 'edit', initial: detail })
  const district = screen.getByLabelText(/^District/)
  const province = screen.getByLabelText(/^Province/)
  expect(district).toHaveValue('Chatuchak')
  await user.selectOptions(province, 'Chiang Mai')
  expect(district).toHaveValue('')
  await user.type(district, 'Fang')
  await user.selectOptions(province, 'Bangkok')
  expect(district).toHaveValue('Fang')
  await user.clear(district)
  await user.type(district, 'Dusit')
  await user.selectOptions(province, 'Nonthaburi')
  expect(district).toHaveValue('Dusit')
})

it('sends region and province together when only the province changes on edit', async () => {
  const user = userEvent.setup()
  const { onSubmit } = renderForm({ mode: 'edit', initial: detail })
  await user.selectOptions(screen.getByLabelText(/^Province/), 'Chiang Mai')
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  expect(screen.getByRole('alert')).toHaveTextContent('District: This field is required.')
  await user.type(screen.getByLabelText(/^District/), 'Fang')
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  expect(onSubmit).toHaveBeenCalledExactlyOnceWith({ updated_at: 'v1', region: 'Northern', province: 'Chiang Mai', district: 'Fang' })
})

describe('a stored province that is not in the catalog', () => {
  const legacy = { ...detail, province: 'Krung Thep', region: 'Middle' }

  it('stays selected and marked, keeps its region, and lets other fields be saved without touching location', async () => {
    const user = userEvent.setup()
    const { onSubmit } = renderForm({ mode: 'edit', initial: legacy })
    const select = screen.getByLabelText(/^Province/)
    expect(select).toHaveValue('Krung Thep')
    expect(within(select).getByRole('option', { name: 'Krung Thep (not in the list)' })).toHaveProperty('selected', true)
    expect(select).toHaveAccessibleDescription(/not in the official list/)
    expect(select).not.toHaveAccessibleDescription('The region is set automatically from the province.')
    expect(regionOutput()).toHaveTextContent('Region: Middle')
    expect(screen.getByLabelText(/^District/)).not.toHaveAttribute('list')
    await user.type(screen.getByLabelText('Collected by'), ' B')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({ updated_at: 'v1', collected_by: 'Somchai B' })
  })

  it('can move to a catalog province and back to the stored one with its region', async () => {
    const user = userEvent.setup()
    renderForm({ mode: 'edit', initial: legacy })
    const select = screen.getByLabelText(/^Province/)
    await user.selectOptions(select, 'Trat')
    expect(regionOutput()).toHaveTextContent('Region: Eastern')
    expect(select).not.toHaveAccessibleDescription(/not in the official list/)
    expect(select).toHaveAccessibleDescription('The region is set automatically from the province.')
    expect(within(select).getByRole('option', { name: 'Krung Thep (not in the list)' })).toBeVisible()
    await user.selectOptions(select, 'Krung Thep (not in the list)')
    expect(regionOutput()).toHaveTextContent('Region: Middle')
    expect(select).toHaveAccessibleDescription(/not in the official list/)
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
  })

  it('is not marked while the catalog is still loading, because nothing can be compared yet', () => {
    renderForm({ mode: 'edit', initial: legacy, toxinState: { kind: 'loading' } })
    expect(within(screen.getByLabelText(/^Province/)).getByRole('option', { name: 'Krung Thep' })).toHaveProperty('selected', true)
    expect(screen.getByLabelText(/^Province/)).not.toHaveAccessibleDescription(/not in the official list/)
  })
})

it('puts a server region mismatch on the province select, focuses it, and says nothing about the read-only region', () => {
  renderForm({ failure: { kind: 'invalid', errors: [{ field: 'region', code: 'REGION_MISMATCH', message: 'region must be Central' }] } })
  const province = screen.getByLabelText(/^Province/)
  expect(province).toHaveFocus()
  expect(province).toHaveAttribute('aria-invalid', 'true')
  expect(province).toHaveAccessibleDescription('The region is set automatically from the province. The region does not match this province. Choose the province again.')
  expect(screen.queryByLabelText('Region')).not.toBeInTheDocument()
  expect(within(screen.getByRole('alert')).getAllByRole('listitem').map((item) => item.textContent))
    .toEqual(['Province: The region does not match this province. Choose the province again.'])
})

it('localizes an unknown province from the server', () => {
  renderForm({ failure: { kind: 'invalid', errors: [{ field: 'province', code: 'INVALID_ENUM', message: 'unknown province' }] } })
  expect(screen.getByLabelText(/^Province/)).toHaveAccessibleDescription('The region is set automatically from the province. Choose one of the listed values.')
})

it('prefills the edit form, locks the sample id, shows the flag checkbox, and keeps Save off until something changes', async () => {
  const user = userEvent.setup()
  const { onSubmit } = renderForm({ mode: 'edit', initial: detail })
  expect(screen.getByRole('form', { name: 'Edit sample' })).toBeVisible()
  expect(screen.getByLabelText('Sample ID')).toHaveAttribute('readonly')
  expect(screen.getByLabelText('Sample ID')).toHaveValue('RIC-2026-001')
  expect(screen.getByText('The sample ID cannot be changed.')).toBeVisible()
  expect(screen.queryByLabelText('Status')).not.toBeInTheDocument()
  expect(screen.getByRole('checkbox', { name: 'Flag for review' })).not.toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'Flag for review' })).toHaveAccessibleDescription(/keeps the Flagged status/)
  expect(screen.getByLabelText('Aflatoxin B1 (AFB1)')).toHaveValue('0.00001')
  expect(screen.getByLabelText('Deoxynivalenol (DON)')).toHaveValue('<LOD')
  expect(screen.getByLabelText('Collection date')).toHaveValue('04/03/2026')
  expect(screen.getByLabelText(/^District/)).toHaveAttribute('aria-required', 'true')
  expect(screen.getByText(/Blank keeps the saved value\./)).toBeVisible()
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
  expect(screen.getByText('Nothing has changed yet.')).toBeVisible()
  fireEvent.submit(screen.getByRole('form', { name: 'Edit sample' }))
  expect(onSubmit).not.toHaveBeenCalled()

  await user.selectOptions(screen.getByLabelText(/^Province/), 'Nonthaburi')
  expect(screen.getByLabelText(/^District/)).toHaveValue('')
  await user.type(screen.getByLabelText(/^District/), 'Bang Yai')
  await user.selectOptions(screen.getByLabelText('Purpose'), 'Not specified')
  await user.click(screen.getByRole('checkbox', { name: 'Flag for review' }))
  await user.type(screen.getByLabelText('Ochratoxin A (OTA)'), '2.25')
  expect(screen.queryByText('Nothing has changed yet.')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  expect(onSubmit).toHaveBeenCalledExactlyOnceWith({
    updated_at: 'v1', region: 'Central', province: 'Nonthaburi', district: 'Bang Yai', purpose: null, flagged: true, mycotoxin_results: { OTA: '2.25' },
  })
})

it('requires district on edit only when the stored sample already has one', async () => {
  const user = userEvent.setup()
  const without = renderForm({ mode: 'edit', initial: { ...detail, district: '' } })
  expect(screen.getByLabelText(/^District/)).not.toHaveAttribute('aria-required')
  await user.selectOptions(screen.getByLabelText(/^Province/), 'Choose a province')
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  expect(without.onSubmit).not.toHaveBeenCalled()
  expect(within(screen.getByRole('alert')).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Province: This field is required.'])
  cleanup()

  const withDistrict = renderForm({ mode: 'edit', initial: detail })
  await user.clear(screen.getByLabelText(/^District/))
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  expect(withDistrict.onSubmit).not.toHaveBeenCalled()
  expect(within(screen.getByRole('alert')).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['District: This field is required.'])
  await user.type(screen.getByLabelText(/^District/), 'Dusit')
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  expect(withDistrict.onSubmit).toHaveBeenCalledExactlyOnceWith({ updated_at: 'v1', district: 'Dusit' })
})

it('explains that clearing a saved toxin keeps it, without counting it as a change', async () => {
  const user = userEvent.setup()
  const { onSubmit } = renderForm({ mode: 'edit', initial: detail })
  const don = screen.getByLabelText('Deoxynivalenol (DON)')
  expect(don).not.toHaveAccessibleDescription(/stays when blank/)
  await user.clear(don)
  expect(don).toHaveAccessibleDescription('The saved result stays when blank. Enter <LOD or ND if not detected, or use Remove.')
  expect(screen.getByLabelText('Zearalenone (ZEA)')).not.toHaveAccessibleDescription(/stays when blank/)
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
  expect(screen.getByText('Nothing has changed yet.')).toBeVisible()
  await user.type(don, 'ND')
  expect(don).not.toHaveAccessibleDescription(/stays when blank/)
  expect(onSubmit).not.toHaveBeenCalled()
})

describe('removing a saved result', () => {
  const removeDon = 'Remove: Deoxynivalenol (DON)'

  it('marks it, says when it goes, and sends its code on save', async () => {
    const user = userEvent.setup()
    const { onSubmit } = renderForm({ mode: 'edit', initial: detail })
    const don = screen.getByLabelText('Deoxynivalenol (DON)')
    await user.clear(don)
    await user.type(don, '7')
    await user.click(screen.getByRole('button', { name: removeDon }))
    expect(don).toHaveValue('<LOD')
    expect(don).toHaveAttribute('readonly')
    expect(don).toHaveAccessibleDescription('This result will be deleted when you save.')
    expect(screen.getByLabelText('Aflatoxin B1 (AFB1)')).not.toHaveAttribute('readonly')
    expect(onSubmit).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({ updated_at: 'v1', remove_mycotoxin_results: ['DON'] })
  })

  it('can be taken back before saving, with the focus still on the button', async () => {
    const user = userEvent.setup()
    renderForm({ mode: 'edit', initial: detail })
    await user.click(screen.getByRole('button', { name: 'Remove: Aflatoxin B1 (AFB1)' }))
    await user.click(screen.getByRole('button', { name: removeDon }))
    const keep = screen.getByRole('button', { name: 'Keep: Deoxynivalenol (DON)' })
    expect(keep).toHaveFocus()
    await user.click(keep)
    expect(screen.getByRole('button', { name: removeDon })).toHaveFocus()
    expect(screen.getByLabelText('Deoxynivalenol (DON)')).not.toHaveAttribute('readonly')
    expect(screen.getByRole('button', { name: 'Keep: Aflatoxin B1 (AFB1)' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Keep: Aflatoxin B1 (AFB1)' }))
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
  })

  it('is offered only for saved results, and not when adding a sample', () => {
    renderForm({ mode: 'edit', initial: detail })
    expect(screen.getAllByRole('button', { name: /^Remove:/ }).map((button) => button.getAttribute('aria-label')))
      .toEqual(['Remove: Aflatoxin B1 (AFB1)', removeDon])
    cleanup()
    renderForm()
    expect(screen.queryByRole('button', { name: /^Remove:/ })).not.toBeInTheDocument()
  })

  it('works for a saved result that has no input, in Thai too', async () => {
    const user = userEvent.setup()
    const { onSubmit } = renderForm({
      mode: 'edit', locale: 'th', initial: { ...detail, toxins: { ...detail.toxins, UNKNOWN: '3.5' } },
      stored: [...storedResults(detailRecord), { code: 'UNKNOWN', label: 'Unknown toxin', value: '3.5' }],
    })
    await user.click(screen.getByRole('button', { name: 'ลบผล: Unknown toxin (UNKNOWN)' }))
    expect(screen.getByText('ผลนี้จะถูกลบเมื่อบันทึก')).toBeVisible()
    expect(screen.getByRole('button', { name: 'เก็บผลไว้: Unknown toxin (UNKNOWN)' })).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'บันทึกการเปลี่ยนแปลง' }))
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({ updated_at: 'v1', remove_mycotoxin_results: ['UNKNOWN'] })
  })
})

it('focuses the first invalid field after a failed local check, falling back to nothing once everything is valid', async () => {
  const user = userEvent.setup()
  const { onSubmit } = renderForm()
  await user.click(screen.getByRole('button', { name: 'Create sample' }))
  expect(screen.getByLabelText(/^Commodity/)).toHaveFocus()
  await user.type(screen.getByLabelText(/^Commodity/), 'Rice')
  await user.click(screen.getByRole('button', { name: 'Create sample' }))
  expect(screen.getByLabelText(/^Province/)).toHaveFocus()
  await user.selectOptions(screen.getByLabelText(/^Province/), 'Bangkok')
  await user.click(screen.getByRole('button', { name: 'Create sample' }))
  expect(screen.getByLabelText(/^District/)).toHaveFocus()
  await user.type(screen.getByLabelText(/^District/), 'Muang')
  await user.type(screen.getByLabelText('Sample ID'), 'test-9')
  await user.click(screen.getByRole('button', { name: 'Create sample' }))
  expect(screen.getByLabelText('Sample ID')).toHaveFocus()
  expect(onSubmit).not.toHaveBeenCalled()
})

it('focuses the first invalid field when a 422 arrives, or the error summary when no field is to blame', () => {
  const { rerender } = renderForm()
  expect(screen.getByLabelText('Notes')).not.toHaveFocus()
  rerender({ failure: { kind: 'invalid', errors: [
    { field: 'additional_info', code: 'VALIDATION_ERROR', message: 'long' }, { field: 'purpose', code: 'INVALID_ENUM', message: 'bad' },
  ] } })
  expect(screen.getByLabelText('Purpose')).toHaveFocus()
  rerender({ failure: null })
  rerender({ failure: { kind: 'invalid', errors: [{ field: 'body', code: 'NO_UPDATABLE_FIELDS', message: 'nothing' }] } })
  expect(screen.getByRole('alert')).toHaveFocus()
})

it('builds the toxin inputs from the catalog it was given and lists unwritable saved results read-only', () => {
  renderForm({
    mode: 'edit', initial: { ...detail, toxins: { ...detail.toxins, UNKNOWN: '3.5' } },
    stored: [...storedResults(detailRecord), { code: 'UNKNOWN', label: 'Unknown toxin', value: '3.5' }],
  })
  expect(screen.queryByRole('textbox', { name: /UNKNOWN/ })).not.toBeInTheDocument()
  expect(screen.getByText('Saved with this sample. The values cannot be changed here, only removed:')).toBeVisible()
  const stored = screen.getByText('Unknown toxin (UNKNOWN)').closest('div')
  expect(stored).toHaveTextContent('3.5 µg/kg')
  expect(screen.queryByText('Aflatoxin B1 (AFB1)', { selector: 'dt' })).not.toBeInTheDocument()
})

it('shows no read-only section when every saved result is writable', () => {
  renderForm({ mode: 'edit', initial: detail, stored: storedResults(detailRecord) })
  expect(screen.queryByText('Saved with this sample. The values cannot be changed here, only removed:')).not.toBeInTheDocument()
})

it('waits for the toxin list: shows a loading state and cannot be submitted', async () => {
  const user = userEvent.setup()
  const { onSubmit } = renderForm({ toxinState: { kind: 'loading' } })
  expect(screen.getByText('Loading the toxin list…')).toBeVisible()
  expect(screen.queryByLabelText('Aflatoxin B1 (AFB1)')).not.toBeInTheDocument()
  await fillRequired(user)
  expect(screen.getByRole('button', { name: 'Create sample' })).toBeDisabled()
  fireEvent.submit(screen.getByRole('form', { name: 'Add sample' }))
  expect(onSubmit).not.toHaveBeenCalled()
})

it('offers a retry when the toxin list failed to load', async () => {
  const user = userEvent.setup()
  const { onSubmit, onRetryOptions } = renderForm({ toxinState: { kind: 'error' } })
  const alert = screen.getByRole('alert')
  expect(alert).toHaveTextContent('Could not load the toxin list, so results cannot be entered yet.')
  expect(screen.getByRole('button', { name: 'Create sample' })).toBeDisabled()
  await user.click(within(alert).getByRole('button', { name: 'Try again' }))
  expect(onRetryOptions).toHaveBeenCalledOnce()
  expect(onSubmit).not.toHaveBeenCalled()
})

it('maps 422 field errors onto their inputs, toxins and the summary, localizing known codes', () => {
  renderForm({
    failure: {
      kind: 'invalid', errors: [
        { field: 'collection_date', code: 'INVALID_DATE', message: 'bad date' },
        { field: 'additional_info', code: 'VALIDATION_ERROR', message: 'too long' },
        { field: 'mycotoxin_results.AFB1', code: 'INVALID_TOXIN_VALUE', message: 'bad number' },
        { field: 'sample_id', code: 'DUPLICATE_SAMPLE_ID', message: 'exists' },
        { field: 'purpose', code: 'SOMETHING_NEW', message: 'Server says no' },
        { field: 'body', code: 'NO_UPDATABLE_FIELDS', message: 'nothing' },
      ],
    },
  })
  expect(screen.getByLabelText('Aflatoxin B1 (AFB1)')).toHaveAccessibleDescription('Enter a number, <LOD, or ND.')
  expect(screen.getByLabelText('Aflatoxin B1 (AFB1)')).toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByLabelText('Sample ID')).toHaveAccessibleDescription(/This sample ID already exists\./)
  expect(screen.getByLabelText('Purpose')).toHaveAccessibleDescription('Server says no')
  expect(screen.getByLabelText('Notes')).toHaveAccessibleDescription('This value is too long.')
  expect(screen.getByLabelText('Collection date')).toHaveAccessibleDescription('Enter a valid date.')
  expect(within(screen.getByRole('alert')).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    'Sample ID: This sample ID already exists.', 'Collection date: Enter a valid date.', 'Purpose: Server says no',
    'Notes: This value is too long.', 'Aflatoxin B1 (AFB1): Enter a number, <LOD, or ND.', 'There are no changes to save.',
  ])
})

it('keeps the input visible on a version conflict, shows it inside the save bar above the buttons, and offers Reload latest', async () => {
  const { onReload } = renderForm({ mode: 'edit', initial: detail, failure: { kind: 'conflict' } })
  const bar = saveBar()
  const alert = within(bar).getByRole('alert')
  expect(alert).toBe(screen.getByRole('alert'))
  expect(within(alert).getByText('Someone else saved this sample first')).toBeVisible()
  expect(within(alert).getByText(/Reload the latest version to keep editing/)).toBeVisible()
  const cancel = within(bar).getByRole('link', { name: 'Cancel' })
  const save = within(bar).getByRole('button', { name: 'Save changes' })
  expect(alert.compareDocumentPosition(cancel) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0)
  expect(alert.compareDocumentPosition(save) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0)
  expect(regionOutput()).toHaveTextContent('Region: Central')
  await userEvent.click(within(alert).getByRole('button', { name: 'Reload latest' }))
  expect(onReload).toHaveBeenCalledOnce()
})

it.each([
  ['denied', 'You do not have permission to save this sample.'], ['missing', 'This sample no longer exists.'],
  ['failed', 'Could not save the sample. Try again.'], ['expired', 'Your session has expired. Sign in again to continue.'],
] as const)('explains a %s failure inside the save bar', async (kind, message) => {
  const { onSignIn } = renderForm({ failure: { kind } })
  const alert = within(saveBar()).getByRole('alert')
  expect(alert).toBe(screen.getByRole('alert'))
  expect(alert).toHaveTextContent(message)
  if (kind === 'expired') {
    await userEvent.click(within(alert).getByRole('button', { name: 'Sign in' }))
    expect(onSignIn).toHaveBeenCalledOnce()
  } else {
    expect(within(alert).queryByRole('button')).not.toBeInTheDocument()
  }
})

it('names the collection date calendar button after its field in English and Thai', async () => {
  const user = userEvent.setup()
  const { rerender } = renderForm({ mode: 'edit', initial: detail })
  await user.click(screen.getByRole('button', { name: 'Open calendar Collection date' }))
  expect(screen.getByRole('dialog', { name: 'Choose date' })).toBeVisible()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

  rerender({ locale: 'th' })
  await user.click(screen.getByRole('button', { name: 'เปิดปฏิทิน วันที่เก็บตัวอย่าง' }))
  expect(screen.getByRole('dialog', { name: 'เลือกวันที่' })).toBeVisible()
})

it('explains a failed reload inside the save bar with Reload latest and no save-failure wording', async () => {
  const { onReload, rerender } = renderForm({ failure: { kind: 'reloadFailed' } })
  const alert = within(saveBar()).getByRole('alert')
  expect(alert).toBe(screen.getByRole('alert'))
  expect(alert).toHaveTextContent('Could not load the latest version. Try again.')
  expect(alert).not.toHaveTextContent('Could not save the sample. Try again.')
  expect(alert).not.toHaveTextContent('Someone else saved this sample first')
  expect(within(alert).queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument()
  await userEvent.click(within(alert).getByRole('button', { name: 'Reload latest' }))
  expect(onReload).toHaveBeenCalledOnce()
  rerender({ failure: null })
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('shows no alert for a plain server-invalid failure without rows, and updates when the failure clears', () => {
  const { rerender } = renderForm({ failure: { kind: 'invalid', errors: [] } })
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  rerender({ failure: { kind: 'failed' } })
  expect(screen.getByRole('alert')).toBeVisible()
  rerender({ failure: null })
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('blocks double submits while pending', async () => {
  const user = userEvent.setup()
  const { onSubmit, rerender } = renderForm()
  await fillRequired(user)
  rerender({ pending: true })
  const button = screen.getByRole('button', { name: 'Saving…' })
  expect(button).toBeDisabled()
  expect(button).toHaveAttribute('aria-busy', 'true')
  fireEvent.submit(screen.getByRole('form', { name: 'Add sample' }))
  expect(onSubmit).not.toHaveBeenCalled()
})

it('renders Thai labels, hints and validation messages', async () => {
  const user = userEvent.setup()
  const { onSubmit } = renderForm({ locale: 'th' })
  expect(screen.getByRole('form', { name: 'เพิ่มตัวอย่าง' })).toBeVisible()
  expect(screen.getByLabelText(/^ผู้เก็บตัวอย่าง/)).toBeVisible()
  expect(screen.getByLabelText('ผลคัดกรอง')).toBeVisible()
  await user.selectOptions(screen.getByLabelText('ประเภทการแปรรูป'), 'ตากแห้ง')
  await user.click(screen.getByRole('button', { name: 'สร้างตัวอย่าง' }))
  expect(onSubmit).not.toHaveBeenCalled()
  expect(within(screen.getByRole('alert')).getByText('ชนิดสินค้า / ชนิดย่อย: จำเป็นต้องกรอกช่องนี้')).toBeVisible()
})

it('shows the flag checkbox checked for a flagged sample, sends flagged:false once cleared, and has no flag on create', async () => {
  const user = userEvent.setup()
  const { onSubmit } = renderForm({ mode: 'edit', initial: { ...detail, flagged: true }, locale: 'th' })
  const flag = screen.getByRole('checkbox', { name: 'ติดธงให้ตรวจสอบ' })
  expect(flag).toBeChecked()
  await user.click(flag)
  await user.click(screen.getByRole('button', { name: 'บันทึกการเปลี่ยนแปลง' }))
  expect(onSubmit).toHaveBeenCalledExactlyOnceWith({ updated_at: 'v1', flagged: false })
  cleanup()
  renderForm()
  expect(screen.queryByRole('checkbox', { name: 'Flag for review' })).not.toBeInTheDocument()
})

function pillGroup(name = 'Filter toxins') {
  return screen.getByRole('group', { name })
}

function pill(name: string | RegExp, groupName?: string) {
  return within(pillGroup(groupName)).getByRole('button', { name })
}

function toxinSearch(name = 'Search toxins') {
  return screen.getByRole('searchbox', { name })
}

describe('toxin search and family pills', () => {
  it('renders a labelled search input and family pills with counts, hiding pills for families without toxins', async () => {
    const user = userEvent.setup()
    renderForm()
    const search = toxinSearch()
    expect(search).toHaveAttribute('type', 'search')
    expect(search).toHaveClass('ws-field', 'ws-field-search')
    expect(search).toHaveAttribute('placeholder', 'Search 5 toxins, e.g. AFB1')
    expect(pillGroup()).toHaveClass('sample-result-pills')
    expect(pill('All (5)')).toHaveClass('sample-result-pill')
    expect(pill('All (5)')).toHaveAttribute('aria-pressed', 'true')
    expect(pill('Aflatoxins (2)')).toHaveAttribute('aria-pressed', 'false')
    expect(pill('Trichothecenes (1)')).toBeVisible()
    expect(pill('Ochratoxins (1)')).toBeVisible()
    expect(pill('Other (1)')).toBeVisible()
    expect(pill('Entered (0)')).toHaveAttribute('aria-pressed', 'false')
    expect(within(pillGroup()).queryByRole('button', { name: /Fumonisins/ })).not.toBeInTheDocument()

    await user.click(pill('Other (1)'))
    expect(screen.getByLabelText('Zearalenone (ZEA)')).toBeVisible()
    expect(screen.queryByLabelText('Aflatoxin B1 (AFB1)')).not.toBeInTheDocument()
    await user.click(pill('All (5)'))

    const withFumonisin: ToxinState = {
      kind: 'ready',
      toxins: [
        { code: 'FB1', label: 'Fumonisin B1', family: 'fumonisin' },
        { code: 'FB2', label: 'Fumonisin B2', family: 'fumonisin' },
        { code: 'AFB1', label: 'Aflatoxin B1', family: 'aflatoxin' },
      ],
    }
    cleanup()
    renderForm({ toxinState: withFumonisin })
    expect(toxinSearch()).toHaveAttribute('placeholder', 'Search 3 toxins, e.g. AFB1')
    expect(pill('Fumonisins (2)')).toBeVisible()
    await user.click(pill('Fumonisins (2)'))
    expect(pill('Fumonisins (2)')).toHaveAttribute('aria-pressed', 'true')
    expect(pill('All (3)')).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByLabelText('Fumonisin B1 (FB1)')).toBeVisible()
    expect(screen.getByLabelText('Fumonisin B2 (FB2)')).toBeVisible()
    expect(screen.queryByLabelText('Aflatoxin B1 (AFB1)')).not.toBeInTheDocument()
  })

  it('matches code or label ignoring case, spaces and hyphens, including t2, ht-2 and aflatoxin b', async () => {
    const user = userEvent.setup()
    const catalog: ToxinState = {
      kind: 'ready',
      toxins: [
        { code: 'T-2', label: 'T-2 Toxin', family: 'trichothecene' },
        { code: 'HT2', label: 'HT2', family: 'trichothecene' },
        { code: 'AFB1', label: 'Aflatoxin B1', family: 'aflatoxin' },
        { code: 'AFB2', label: 'Aflatoxin B2', family: 'aflatoxin' },
        { code: 'DON', label: 'Deoxynivalenol', family: 'trichothecene' },
        { code: 'XYZ', label: 'Plain toxin', family: 'other' },
      ],
    }
    renderForm({ toxinState: catalog })
    const search = toxinSearch()

    await user.type(search, 't2')
    expect(screen.getByLabelText('T-2 Toxin (T-2)')).toBeVisible()
    expect(screen.queryByLabelText('Aflatoxin B1 (AFB1)')).not.toBeInTheDocument()

    await user.clear(search)
    await user.type(search, 'ht-2')
    expect(screen.getByLabelText('HT2 (HT2)')).toBeVisible()
    expect(screen.queryByLabelText('T-2 Toxin (T-2)')).not.toBeInTheDocument()

    await user.clear(search)
    await user.type(search, '  ht - 2  ')
    expect(screen.getByLabelText('HT2 (HT2)')).toBeVisible()

    await user.clear(search)
    await user.type(search, 'aflatoxin b')
    expect(screen.getByLabelText('Aflatoxin B1 (AFB1)')).toBeVisible()
    expect(screen.getByLabelText('Aflatoxin B2 (AFB2)')).toBeVisible()
    expect(screen.queryByLabelText('HT2 (HT2)')).not.toBeInTheDocument()

    await user.clear(search)
    await user.type(search, 'DEOXY')
    expect(screen.getByLabelText('Deoxynivalenol (DON)')).toBeVisible()
    expect(screen.queryByLabelText('Aflatoxin B1 (AFB1)')).not.toBeInTheDocument()

    await user.clear(search)
    await user.type(search, 'xyz')
    expect(screen.getByLabelText('Plain toxin (XYZ)')).toBeVisible()
    expect(screen.queryByLabelText('Deoxynivalenol (DON)')).not.toBeInTheDocument()
  })

  it('does not submit the form on Enter in the search field, while normal submit still works', async () => {
    const user = userEvent.setup()
    const { onSubmit } = renderForm()
    await fillRequired(user)
    const search = toxinSearch()
    await user.type(search, 'AFB1{enter}')
    expect(search).toHaveValue('AFB1')
    expect(onSubmit).not.toHaveBeenCalled()
    expect(fireEvent.keyDown(search, { key: 'Enter' })).toBe(false)
    expect(fireEvent.keyDown(search, { key: 'x' })).toBe(true)

    await user.click(screen.getByRole('button', { name: 'Create sample' }))
    expect(onSubmit).toHaveBeenCalledOnce()
  })

  it('combines pill and search, keeps filter controls on zero results, and one button clears both', async () => {
    const user = userEvent.setup()
    renderForm()
    await user.type(toxinSearch(), '2')
    expect(screen.getByLabelText('Aflatoxin B2 (AFB2)')).toBeVisible()
    expect(screen.queryByLabelText('Aflatoxin B1 (AFB1)')).not.toBeInTheDocument()

    await user.click(pill('Aflatoxins (2)'))
    expect(pill('Aflatoxins (2)')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByLabelText('Aflatoxin B2 (AFB2)')).toBeVisible()
    expect(screen.queryByLabelText('Aflatoxin B1 (AFB1)')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Deoxynivalenol (DON)')).not.toBeInTheDocument()

    await user.click(pill('Other (1)'))
    expect(pill('Other (1)')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByLabelText('Zearalenone (ZEA)')).not.toBeInTheDocument()
    const clear = screen.getByRole('button', { name: 'Clear search and filter' })
    expect(clear).toBeVisible()
    const message = screen.getByText('No toxins match the current search and filter.')
    expect(message).toBeVisible()
    const panel = message.parentElement
    if (!panel) throw new Error('Empty state panel missing')
    expect(within(panel).getAllByRole('button')).toEqual([clear])

    await user.click(clear)
    expect(toxinSearch()).toHaveFocus()
    expect(toxinSearch()).toHaveValue('')
    expect(pill('All (5)')).toHaveAttribute('aria-pressed', 'true')
    expect(pill('Other (1)')).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getAllByRole('textbox').filter((input) => input.getAttribute('name')?.startsWith('toxin-'))).toHaveLength(5)
    expect(screen.queryByText('No toxins match the current search and filter.')).not.toBeInTheDocument()
  })

  it('keeps a value typed in a filtered-out input and submits it exactly as typed', async () => {
    const user = userEvent.setup()
    const { onSubmit } = renderForm()
    await fillRequired(user)
    await user.type(screen.getByLabelText('Aflatoxin B1 (AFB1)'), '0.00001000')
    await user.type(toxinSearch(), 'DON')
    expect(screen.queryByLabelText('Aflatoxin B1 (AFB1)')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '<LOD: Deoxynivalenol (DON)' }))
    await user.click(screen.getByRole('button', { name: 'Create sample' }))
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      sub_type: 'Rice', province: 'Bangkok', region: 'Central', district: 'Muang',
      mycotoxin_results: { AFB1: '0.00001000', DON: '<LOD' },
    }))
  })

  it('always shows a toxin with a 422 error whatever the filter says and gives it focus, and keeps StoredOnlyResults visible', async () => {
    const user = userEvent.setup()
    const { rerender } = renderForm({
      mode: 'edit',
      initial: { ...detail, toxins: { ...detail.toxins, UNKNOWN: '3.5' } },
      stored: [...storedResults(detailRecord), { code: 'UNKNOWN', label: 'Unknown toxin', value: '3.5' }],
    })
    const search = toxinSearch()
    await user.type(search, 'OTA')
    await user.click(pill('Ochratoxins (1)'))
    expect(screen.queryByLabelText('Aflatoxin B1 (AFB1)')).not.toBeInTheDocument()
    expect(screen.getByText('Unknown toxin (UNKNOWN)')).toBeVisible()

    rerender({ failure: { kind: 'invalid', errors: [{ field: 'mycotoxin_results.AFB1', code: 'INVALID_TOXIN_VALUE', message: 'bad number' }] } })
    const afb1 = screen.getByLabelText('Aflatoxin B1 (AFB1)')
    expect(afb1).toBeVisible()
    expect(afb1).toHaveFocus()
    expect(afb1).toHaveAttribute('aria-invalid', 'true')
    expect(afb1).toHaveAccessibleDescription('Enter a number, <LOD, or ND.')
    expect(toxinSearch()).toHaveValue('OTA')
    expect(screen.getByLabelText('Ochratoxin A (OTA)')).toBeVisible()

    await user.clear(toxinSearch())
    await user.type(toxinSearch(), 'no-such-toxin-zzz')
    expect(screen.getByLabelText('Aflatoxin B1 (AFB1)')).toBeVisible()
    expect(screen.queryByText('No toxins match the current search and filter.')).not.toBeInTheDocument()
    expect(screen.getByText('Unknown toxin (UNKNOWN)')).toBeVisible()

    cleanup()
    renderForm({
      mode: 'edit', initial: { ...detail, toxins: { ...detail.toxins, UNKNOWN: '3.5' } },
      stored: [...storedResults(detailRecord), { code: 'UNKNOWN', label: 'Unknown toxin', value: '3.5' }],
    })
    await user.type(toxinSearch(), 'no-such-toxin-zzz')
    expect(screen.getByText('No toxins match the current search and filter.')).toBeVisible()
    expect(screen.getByText('Unknown toxin (UNKNOWN)')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Remove: Unknown toxin (UNKNOWN)' })).toBeVisible()
  })

  it('shows Thai toolbar labels, counts and clear-filter text', async () => {
    const user = userEvent.setup()
    renderForm({ locale: 'th' })
    const search = toxinSearch('ค้นหาสารพิษ')
    expect(search).toHaveAttribute('placeholder', 'ค้นหาสารพิษ 5 ชนิด เช่น AFB1')
    expect(pill('ทั้งหมด (5)', 'กรองสารพิษ')).toHaveAttribute('aria-pressed', 'true')
    expect(pill('อะฟลาทอกซิน (2)', 'กรองสารพิษ')).toBeVisible()
    expect(pill('กรอกแล้ว (0)', 'กรองสารพิษ')).toBeVisible()
    await user.type(search, 'ไม่พบสารตัวนี้')
    expect(screen.getByText('ไม่พบสารพิษที่ตรงกับคำค้นและตัวกรองที่เลือก')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'ล้างคำค้นและตัวกรอง' }))
    expect(search).toHaveValue('')
    expect(screen.getByLabelText('Aflatoxin B1 (AFB1)')).toBeVisible()
  })
})

describe('Entered filter and entered count', () => {
  it('snapshots entered toxins when pressed, never hides an input being emptied, and refreshes on re-press', async () => {
    const user = userEvent.setup()
    renderForm()
    await user.type(screen.getByLabelText('Aflatoxin B1 (AFB1)'), '0.00001')
    await user.type(screen.getByLabelText('Deoxynivalenol (DON)'), '0')
    await user.type(screen.getByLabelText('Aflatoxin B2 (AFB2)'), '   ')
    expect(pill('Entered (2)')).toBeVisible()
    expect(within(saveBar()).getByText('2 / 5 toxins entered')).toBeVisible()

    await user.click(pill('Entered (2)'))
    expect(pill('Entered (2)')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByLabelText('Aflatoxin B1 (AFB1)')).toBeVisible()
    const don = screen.getByLabelText('Deoxynivalenol (DON)')
    expect(don).toBeVisible()
    expect(screen.queryByLabelText('Aflatoxin B2 (AFB2)')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Ochratoxin A (OTA)')).not.toBeInTheDocument()

    await user.clear(don)
    expect(don).toBeInTheDocument()
    expect(don).toHaveValue('')
    expect(pill('Entered (1)')).toBeVisible()
    expect(within(saveBar()).getByText('1 / 5 toxins entered')).toBeVisible()

    await user.click(pill('Entered (1)'))
    expect(screen.queryByLabelText('Deoxynivalenol (DON)')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Aflatoxin B1 (AFB1)')).toBeVisible()

    await user.click(pill('All (5)'))
    await user.type(screen.getByLabelText('Ochratoxin A (OTA)'), '4.2')
    await user.click(pill('Ochratoxins (1)'))
    expect(screen.getByLabelText('Ochratoxin A (OTA)')).toBeVisible()
    expect(screen.queryByLabelText('Aflatoxin B1 (AFB1)')).not.toBeInTheDocument()
    await user.click(pill('Entered (2)'))
    expect(screen.getByLabelText('Ochratoxin A (OTA)')).toBeVisible()
    expect(screen.getByLabelText('Aflatoxin B1 (AFB1)')).toBeVisible()
    expect(screen.queryByLabelText('Zearalenone (ZEA)')).not.toBeInTheDocument()
  })

  it('counts only non-blank and non-removed inputs in both the pill and save bar, and shows the unchanged note on edit only', async () => {
    const user = userEvent.setup()
    renderForm({ mode: 'edit', initial: detail })
    expect(within(saveBar()).getByText('2 / 5 toxins entered')).toBeVisible()
    expect(within(saveBar()).getByText('Nothing has changed yet.')).toBeVisible()
    expect(pill('Entered (2)')).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Remove: Deoxynivalenol (DON)' }))
    expect(screen.getByLabelText('Deoxynivalenol (DON)')).toHaveValue('<LOD')
    expect(pill('Entered (1)')).toBeVisible()
    expect(within(saveBar()).getByText('1 / 5 toxins entered')).toBeVisible()
    expect(within(saveBar()).queryByText('Nothing has changed yet.')).not.toBeInTheDocument()
    await user.click(pill('Entered (1)'))
    expect(screen.getByLabelText('Aflatoxin B1 (AFB1)')).toBeVisible()
    expect(screen.queryByLabelText('Deoxynivalenol (DON)')).not.toBeInTheDocument()
    await user.click(pill('All (5)'))

    await user.clear(screen.getByLabelText('Aflatoxin B1 (AFB1)'))
    expect(pill('Entered (0)')).toBeVisible()
    expect(within(saveBar()).getByText('0 / 5 toxins entered')).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Keep: Deoxynivalenol (DON)' }))
    expect(pill('Entered (1)')).toBeVisible()
    expect(within(saveBar()).getByText('1 / 5 toxins entered')).toBeVisible()
  })

  it('shows no toxin number in the save bar while the toxin list is loading or failed to load, in Thai too', () => {
    renderForm({ toxinState: { kind: 'loading' }, locale: 'th' })
    const loadingBar = screen.getByRole('region', { name: 'บันทึกตัวอย่าง' })
    expect(within(loadingBar).queryByText(/กรอกแล้ว/)).not.toBeInTheDocument()
    expect(within(loadingBar).getByRole('button', { name: 'สร้างตัวอย่าง' })).toBeDisabled()
    expect(within(loadingBar).getByRole('link', { name: 'ยกเลิก' })).toBeVisible()

    cleanup()
    renderForm({ toxinState: { kind: 'error' } })
    expect(within(saveBar()).queryByText(/toxins entered/)).not.toBeInTheDocument()
    expect(within(saveBar()).queryByRole('alert')).not.toBeInTheDocument()
    expect(within(saveBar()).getByRole('button', { name: 'Create sample' })).toBeDisabled()
  })

  it('renders the Thai count text and button names in the bar, updating live as values are typed', async () => {
    const user = userEvent.setup()
    renderForm({ locale: 'th' })
    const bar = screen.getByRole('region', { name: 'บันทึกตัวอย่าง' })
    expect(within(bar).getByText('กรอกแล้ว 0 / 5 ชนิด')).toBeVisible()
    await user.type(screen.getByLabelText('Aflatoxin B1 (AFB1)'), '1234.56789')
    expect(within(bar).getByText('กรอกแล้ว 1 / 5 ชนิด')).toBeVisible()
    expect(screen.getByLabelText('Aflatoxin B1 (AFB1)')).toHaveAttribute('placeholder', 'เช่น 0.00001')
    await user.click(screen.getByRole('button', { name: '<LOD: Deoxynivalenol (DON)' }))
    expect(screen.getByLabelText('Deoxynivalenol (DON)')).toHaveValue('<LOD')
    expect(within(bar).getByRole('button', { name: 'สร้างตัวอย่าง' })).toBeEnabled()
  })
})

describe('<LOD one-click button and row layout', () => {
  it('turns <LOD on, off, over a typed number, is exact-case, skips Tab order and keeps mouse focus for the next Tab', async () => {
    const user = userEvent.setup()
    renderForm()
    const afb1 = screen.getByLabelText('Aflatoxin B1 (AFB1)')
    const afb2 = screen.getByLabelText('Aflatoxin B2 (AFB2)')
    const lod = screen.getByRole('button', { name: '<LOD: Aflatoxin B1 (AFB1)' })
    expect(lod).toHaveTextContent('<LOD')
    expect(lod).toHaveClass('ws-control')
    expect(lod).toHaveAttribute('type', 'button')
    expect(lod).toHaveAttribute('tabindex', '-1')
    expect(lod).toHaveAttribute('aria-pressed', 'false')

    await user.click(lod)
    expect(afb1).toHaveValue('<LOD')
    expect(lod).toHaveAttribute('aria-pressed', 'true')
    expect(lod).toHaveFocus()
    await user.tab()
    expect(afb2).toHaveFocus()

    await user.clear(afb1)
    await user.type(afb1, '0.25')
    expect(lod).toHaveAttribute('aria-pressed', 'false')
    await user.click(lod)
    expect(afb1).toHaveValue('<LOD')
    expect(lod).toHaveAttribute('aria-pressed', 'true')
    await user.click(lod)
    expect(afb1).toHaveValue('')
    expect(lod).toHaveAttribute('aria-pressed', 'false')

    await user.type(afb1, '<lod')
    expect(lod).toHaveAttribute('aria-pressed', 'false')
    await user.click(lod)
    expect(afb1).toHaveValue('<LOD')
    expect(lod).toHaveAttribute('aria-pressed', 'true')
  })

  it('lets keyboard users Tab from toxin input to toxin input without stopping at <LOD buttons', async () => {
    const user = userEvent.setup()
    renderForm()
    const afb1 = screen.getByLabelText('Aflatoxin B1 (AFB1)')
    afb1.focus()
    await user.keyboard('{Tab}')
    expect(screen.getByLabelText('Aflatoxin B2 (AFB2)')).toHaveFocus()
    await user.keyboard('{Tab}')
    expect(screen.getByLabelText('Deoxynivalenol (DON)')).toHaveFocus()
  })

  it('disables the <LOD button while marked for removal and re-enables it when kept, and submits a replacement <LOD', async () => {
    const user = userEvent.setup()
    const { onSubmit } = renderForm({ mode: 'edit', initial: detail })
    const afb1 = screen.getByLabelText('Aflatoxin B1 (AFB1)')
    const lod = screen.getByRole('button', { name: '<LOD: Aflatoxin B1 (AFB1)' })
    expect(lod).toBeEnabled()
    expect(lod).toHaveAttribute('aria-pressed', 'false')

    await user.click(screen.getByRole('button', { name: 'Remove: Aflatoxin B1 (AFB1)' }))
    expect(lod).toBeDisabled()
    await user.click(lod)
    expect(afb1).toHaveValue('0.00001')
    expect(lod).toHaveAttribute('aria-pressed', 'false')

    await user.click(screen.getByRole('button', { name: 'Keep: Aflatoxin B1 (AFB1)' }))
    expect(lod).toBeEnabled()
    await user.click(lod)
    expect(afb1).toHaveValue('<LOD')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({ updated_at: 'v1', mycotoxin_results: { AFB1: '<LOD' } })
  })

  it('puts input, unit, <LOD and Remove in one nowrap row and widens columns only for a form with saved results', () => {
    renderForm({ mode: 'edit', initial: { ...detail, toxins: { AFB1: '0.00001' } } })
    const afb1 = screen.getByLabelText('Aflatoxin B1 (AFB1)')
    const grid = toxinGridOf(afb1)
    expect(grid).toHaveClass('sample-toxin-grid', 'sample-toxin-grid-saved')
    const row = afb1.parentElement
    expect(row).toHaveClass('sample-toxin-input')
    if (!row) throw new Error('Toxin row missing')
    expect(within(row).getByText('µg/kg')).toBeVisible()
    expect(within(row).getByRole('button', { name: '<LOD: Aflatoxin B1 (AFB1)' })).toBeVisible()
    expect(within(row).getByRole('button', { name: 'Remove: Aflatoxin B1 (AFB1)' })).toBeVisible()

    cleanup()
    renderForm()
    const createGrid = toxinGridOf(screen.getByLabelText('Aflatoxin B1 (AFB1)'))
    expect(createGrid).toHaveClass('sample-toxin-grid')
    expect(createGrid).not.toHaveClass('sample-toxin-grid-saved')
  })

  it('keeps the wide columns while a filter hides the saved rows, and the narrow ones when no saved result has an input', async () => {
    const user = userEvent.setup()
    renderForm({ mode: 'edit', initial: { ...detail, toxins: { AFB1: '0.00001' } } })
    await user.click(pill('Other (1)'))
    expect(toxinGridOf(screen.getByLabelText('Zearalenone (ZEA)'))).toHaveClass('sample-toxin-grid-saved')

    cleanup()
    renderForm({ mode: 'edit', initial: { ...detail, toxins: { UNKNOWN: '3.5' } }, stored: [{ code: 'UNKNOWN', label: 'Unknown toxin', value: '3.5' }] })
    expect(toxinGridOf(screen.getByLabelText('Zearalenone (ZEA)'))).not.toHaveClass('sample-toxin-grid-saved')
  })
})

describe('save bar and error placement', () => {
  it('keeps the field error summary above the bar in the page flow and outside the bar', async () => {
    const user = userEvent.setup()
    renderForm()
    await user.click(screen.getByRole('button', { name: 'Create sample' }))
    const alert = screen.getByRole('alert')
    expect(alert).toHaveAttribute('data-error-summary')
    expect(alert).toHaveAttribute('tabindex', '-1')
    const bar = saveBar()
    expect(bar.contains(alert)).toBe(false)
    expect(within(bar).queryByRole('alert')).not.toBeInTheDocument()
    expect(alert.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0)
  })

  it.each(['failed', 'conflict', 'expired', 'reloadFailed'] as const)('replaces an earlier %s failure in the bar by the field errors of the next attempt', async (kind) => {
    const user = userEvent.setup()
    renderForm({ failure: { kind } })
    expect(within(saveBar()).getByRole('alert')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Create sample' }))
    expect(screen.getByRole('alert')).toHaveAttribute('data-error-summary')
    expect(within(saveBar()).queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('client-side collection date validation', () => {
  it('blocks create with 31/02/2026, puts INVALID_DATE at the box and in the summary with focus on the box, and saves once corrected', async () => {
    const user = userEvent.setup()
    const { onSubmit } = renderForm()
    await fillRequired(user)
    const date = screen.getByLabelText('Collection date')
    await user.type(date, '31022026')
    expect(date).toHaveValue('31/02/2026')

    await user.click(screen.getByRole('button', { name: 'Create sample' }))
    expect(onSubmit).not.toHaveBeenCalled()
    expect(date).toHaveValue('31/02/2026')
    expect(date).toHaveAttribute('aria-invalid', 'true')
    expect(date).toHaveAccessibleDescription('Enter a valid date.')
    expect(date).toHaveFocus()
    expect(screen.getAllByText('Enter a valid date.')).toHaveLength(1)
    const summary = screen.getByRole('alert')
    expect(within(summary).queryByText('Enter a valid date.')).not.toBeInTheDocument()
    expect(within(summary).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Collection date: Enter a valid date.'])

    await user.clear(date)
    await user.type(date, '29022028')
    await user.click(screen.getByRole('button', { name: 'Create sample' }))
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ collection_date: '2028-02-29' }))
    expect(date).not.toHaveAttribute('aria-invalid', 'true')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('says on leaving the box that the text is no date, before anything is sent, and then once', async () => {
    const user = userEvent.setup()
    renderForm()
    const date = screen.getByLabelText('Collection date')
    await user.type(date, '31022026')
    await user.click(screen.getByLabelText('Notes'))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a real date as dd/mm/yyyy.')
    expect(date).toHaveAttribute('aria-invalid', 'true')
    await fillRequired(user)
    await user.click(screen.getByRole('button', { name: 'Create sample' }))
    expect(screen.queryByText('Enter a real date as dd/mm/yyyy.')).not.toBeInTheDocument()
    expect(date).toHaveAccessibleDescription('Enter a valid date.')
  })

  it('blocks edit with half-typed 12/0 beside another change, and allows an empty date', async () => {
    const user = userEvent.setup()
    const { onSubmit } = renderForm({ mode: 'edit', initial: detail })
    const date = screen.getByLabelText('Collection date')
    await user.clear(date)
    await user.type(date, '120')
    expect(date).toHaveValue('12/0')
    await user.type(screen.getByLabelText('Notes'), '!!')
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled()

    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(onSubmit).not.toHaveBeenCalled()
    expect(date).toHaveValue('12/0')
    expect(date).toHaveAttribute('aria-invalid', 'true')
    expect(date).toHaveAccessibleDescription('Enter a valid date.')
    expect(date).toHaveFocus()
    expect(screen.getAllByText('Enter a valid date.')).toHaveLength(1)
    expect(within(screen.getByRole('alert')).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Collection date: Enter a valid date.',
    ])

    await user.clear(date)
    await user.type(date, '31022026')
    fireEvent.submit(screen.getByRole('form', { name: 'Edit sample' }))
    expect(onSubmit).not.toHaveBeenCalled()
    expect(date).toHaveValue('31/02/2026')
    expect(date).toHaveAccessibleDescription('Enter a valid date.')
    expect(date).toHaveFocus()

    await user.clear(date)
    expect(date).toHaveValue('')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ collection_date: null, additional_info: 'cold!!' }))
    expect(date).not.toHaveAttribute('aria-invalid', 'true')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('says at the box what is wrong while a cut-off date is all that was touched on edit, and keeps Save off', async () => {
    const user = userEvent.setup()
    renderForm({ mode: 'edit', initial: detail })
    const date = screen.getByLabelText('Collection date')
    const saved = '04/03/2026'
    expect(date).toHaveValue(saved)
    expect(screen.getByText('Nothing has changed yet.')).toBeInTheDocument()
    await user.type(date, '{Backspace}')
    expect(date).toBeInvalid()
    await user.tab()
    expect(screen.getByText('Nothing has changed yet.')).toBeInTheDocument()
    await user.tab()
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a real date as dd/mm/yyyy.')
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
    expect(screen.queryByText('Nothing has changed yet.')).not.toBeInTheDocument()

    await user.type(date, saved.slice(-1))
    await user.click(screen.getByLabelText('Notes'))
    expect(date).toHaveValue(saved)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByText('Nothing has changed yet.')).toBeInTheDocument()

    // The saved day chosen in the calendar puts the text right too, with the focus still on the field.
    await user.type(date, '{Backspace}')
    await user.click(screen.getByLabelText('Notes'))
    expect(screen.queryByText('Nothing has changed yet.')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Open calendar Collection date' }))
    await user.click(within(screen.getByRole('gridcell', { selected: true })).getByRole('button'))
    expect(date).toHaveValue(saved)
    expect(screen.getByText('Nothing has changed yet.')).toBeInTheDocument()
  })

  it('shows the Thai errDate text for a refused client-side date in edit', async () => {
    const user = userEvent.setup()
    const { onSubmit } = renderForm({ mode: 'edit', initial: detail, locale: 'th' })
    const date = screen.getByLabelText('วันที่เก็บตัวอย่าง')
    await user.clear(date)
    await user.type(date, '120')
    await user.type(screen.getByLabelText('หมายเหตุ'), 'x')

    await user.click(screen.getByRole('button', { name: 'บันทึกการเปลี่ยนแปลง' }))
    expect(onSubmit).not.toHaveBeenCalled()
    expect(date).toHaveAttribute('aria-invalid', 'true')
    expect(date).toHaveAccessibleDescription('กรอกวันที่ให้ถูกต้อง')
    expect(date).toHaveFocus()
    expect(screen.getAllByText('กรอกวันที่ให้ถูกต้อง')).toHaveLength(1)
    expect(within(screen.getByRole('alert')).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'วันที่เก็บตัวอย่าง: กรอกวันที่ให้ถูกต้อง',
    ])
  })
})
