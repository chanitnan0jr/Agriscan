import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import { SampleForm } from './SampleForm'
import type { SampleDetail } from './samplesApi'
import { emptySampleValues, storedResults, valuesFromDetail, type SampleFormValues, type StoredResult, type ToxinState, type WriteFailure } from './sampleWrite'

const toxins: ToxinState = {
  kind: 'ready', toxins: [
    { code: 'AFB1', label: 'Aflatoxin B1' }, { code: 'AFB2', label: 'Aflatoxin B2' }, { code: 'DON', label: 'Deoxynivalenol' },
    { code: 'OTA', label: 'Ochratoxin A' }, { code: 'ZEA', label: 'Zearalenone' },
  ],
}
const options = {
  locations: [
    { region: 'Central', province: 'Bangkok' }, { region: 'Central', province: 'Nakhon Pathom' },
    { region: 'North', province: 'Chiang Mai' }, { region: '', province: 'Unplaced' }, { region: 'South', province: '' },
  ],
  subTypes: ['Rice', 'Maize'],
}
const detailRecord: SampleDetail = {
  sample_id: 'RIC-2026-001', sub_type: 'Rice', province: 'Bangkok', region: 'Central', district: 'Chatuchak', food_feed_type: 'food',
  collection_date: '2026-03-04', received_at: '2026-05-01T00:00:00Z', status: 'completed', tested_toxin_count: 2, positive_toxin_count: 1,
  screening_result: 'positive', additional_info: 'cold', purpose: 'research', sample_type: 'field', processing_type: 'raw',
  collected_by: 'Somchai', recorded_by_id: 7, updated_at: '2026-05-02T00:00:00.123456Z',
  process_logs: [{ state: 'registered', test_id: '', notes: '', conducted_by: 'Dr A', created_at: '2026-05-01T03:00:00Z' }],
  mycotoxin_results: [
    { toxin_code: 'AFB1', label: 'Aflatoxin B1', value: '0.00001', is_below_lod: false, unit: 'ug_kg', updated_at: '2026-05-02T00:00:00Z' },
    { toxin_code: 'DON', label: 'Deoxynivalenol', value: '0', is_below_lod: true, unit: 'ug_kg', updated_at: '2026-05-02T00:00:00Z' },
  ],
}
const detail = valuesFromDetail(detailRecord)

function renderForm({ mode = 'create', initial = emptySampleValues, failure = null, pending = false, locale = 'en', toxinState = toxins, stored }: {
  mode?: 'create' | 'edit'; initial?: SampleFormValues; failure?: WriteFailure | null; pending?: boolean; locale?: Locale
  toxinState?: ToxinState; stored?: readonly StoredResult[]
} = {}) {
  const handlers = { onSubmit: vi.fn(), onReload: vi.fn(), onRetryOptions: vi.fn(), onSignIn: vi.fn() }
  const ui = (next: { failure?: WriteFailure | null; pending?: boolean }) => (
    <MemoryRouter>
      <LocaleContext value={{ locale, setLocale: () => undefined }}>
        <SampleForm mode={mode} initial={initial} {...(stored ? { stored } : {})} updatedAt={mode === 'edit' ? 'v1' : ''} options={{ ...options, toxins: toxinState }}
          pending={next.pending ?? pending} failure={next.failure === undefined ? failure : next.failure} cancelTo="/samples/detail?sample_id=A" {...handlers} />
      </LocaleContext>
    </MemoryRouter>
  )
  const view = render(ui({}))
  return { ...handlers, rerender: (next: { failure?: WriteFailure | null; pending?: boolean }) => view.rerender(ui(next)) }
}

async function fillRequired(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/^Commodity/), 'Rice')
  await user.type(screen.getByLabelText(/^Region/), 'Central')
  await user.type(screen.getByLabelText(/^Province/), 'Bangkok')
  await user.type(screen.getByLabelText(/^District/), 'Muang')
}

afterEach(() => vi.restoreAllMocks())

it('renders the create form with required markers, exact-decimal toxin inputs, and an optional district-required rule', () => {
  renderForm()
  const form = screen.getByRole('form', { name: 'Add sample' })
  for (const name of [/^Commodity/, /^Region/, /^Province/, /^District/]) {
    expect(within(form).getByLabelText(name)).toHaveAttribute('aria-required', 'true')
  }
  expect(screen.getByLabelText(/^Commodity/)).toHaveAccessibleName(/^Commodity \/ sub-type.*\(required\)$/)
  expect(screen.getByLabelText('Sample ID')).not.toHaveAttribute('aria-required')
  expect(screen.getByLabelText('Sample ID')).toBeEnabled()
  expect(screen.getByText('Leave blank to generate one automatically. IDs cannot start with TEST-.')).toBeVisible()
  expect(screen.queryByLabelText('Status')).not.toBeInTheDocument()
  expect(screen.getAllByRole('textbox', { name: /\(.+\)$/ }).filter((input) => input.getAttribute('name')?.startsWith('toxin-'))).toHaveLength(5)
  const afb1 = screen.getByLabelText('Aflatoxin B1 (AFB1)')
  expect(afb1).toHaveAttribute('inputmode', 'decimal')
  expect(afb1).toHaveAttribute('placeholder', 'e.g. 0.00001 or <LOD')
  expect(screen.getByText(/Enter a number, <LOD or ND\. Leave blank to skip a toxin\./)).toBeVisible()
  expect(screen.getByLabelText('Collection date')).toHaveValue('')
  expect(screen.getByText('Leave empty if unknown. It is never filled in automatically.')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Create sample' })).toBeEnabled()
  expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', '/samples/detail?sample_id=A')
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
    'Sample ID: Sample IDs cannot start with TEST-.', 'Commodity / sub-type: This field is required.', 'Region: This field is required.',
    'Province: This field is required.', 'District: This field is required.',
  ])
  expect(screen.getByLabelText(/^Region/)).toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByLabelText(/^Region/)).toHaveAccessibleDescription('This field is required.')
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

it('suggests regions, narrows provinces to the typed region, and falls back to every province', async () => {
  const user = userEvent.setup()
  renderForm()
  const optionsOf = (field: RegExp) => {
    const list = screen.getByLabelText(field).getAttribute('list')
    return [...document.querySelectorAll(`datalist[id="${list}"] option`)].map((option) => option.getAttribute('value'))
  }
  expect(optionsOf(/^Commodity/)).toEqual(['Rice', 'Maize'])
  expect(optionsOf(/^Region/)).toEqual(['Central', 'North', 'South'])
  expect(optionsOf(/^Province/)).toEqual(['Bangkok', 'Nakhon Pathom', 'Chiang Mai', 'Unplaced'])
  await user.type(screen.getByLabelText(/^Region/), ' Central ')
  expect(optionsOf(/^Province/)).toEqual(['Bangkok', 'Nakhon Pathom'])
  expect(screen.getByLabelText(/^District/)).not.toHaveAttribute('list')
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

  await user.clear(screen.getByLabelText(/^Region/))
  await user.type(screen.getByLabelText(/^Region/), 'North')
  await user.selectOptions(screen.getByLabelText('Purpose'), 'Not specified')
  await user.click(screen.getByRole('checkbox', { name: 'Flag for review' }))
  await user.type(screen.getByLabelText('Ochratoxin A (OTA)'), '2.25')
  expect(screen.queryByText('Nothing has changed yet.')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  expect(onSubmit).toHaveBeenCalledExactlyOnceWith({
    updated_at: 'v1', region: 'North', purpose: null, flagged: true, mycotoxin_results: { OTA: '2.25' },
  })
})

it('requires district on edit only when the stored sample already has one', async () => {
  const user = userEvent.setup()
  const without = renderForm({ mode: 'edit', initial: { ...detail, district: '' } })
  expect(screen.getByLabelText(/^District/)).not.toHaveAttribute('aria-required')
  await user.clear(screen.getByLabelText(/^Province/))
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

it('explains that clearing a saved toxin cannot remove it, without counting it as a change', async () => {
  const user = userEvent.setup()
  const { onSubmit } = renderForm({ mode: 'edit', initial: detail })
  const don = screen.getByLabelText('Deoxynivalenol (DON)')
  expect(don).not.toHaveAccessibleDescription(/can't be removed/)
  await user.clear(don)
  expect(don).toHaveAccessibleDescription("Saved results can't be removed here. Enter <LOD or ND if not detected.")
  expect(screen.getByLabelText('Zearalenone (ZEA)')).not.toHaveAccessibleDescription(/can't be removed/)
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
  expect(screen.getByText('Nothing has changed yet.')).toBeVisible()
  await user.type(don, 'ND')
  expect(don).not.toHaveAccessibleDescription(/can't be removed/)
  expect(onSubmit).not.toHaveBeenCalled()
})

it('focuses the first invalid field after a failed local check, falling back to nothing once everything is valid', async () => {
  const user = userEvent.setup()
  const { onSubmit } = renderForm()
  await user.click(screen.getByRole('button', { name: 'Create sample' }))
  expect(screen.getByLabelText(/^Commodity/)).toHaveFocus()
  await user.type(screen.getByLabelText(/^Commodity/), 'Rice')
  await user.type(screen.getByLabelText(/^Region/), 'Central')
  await user.type(screen.getByLabelText(/^Province/), 'Bangkok')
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
  expect(screen.queryByLabelText(/UNKNOWN/)).not.toBeInTheDocument()
  expect(screen.getByText('Saved with this sample but not editable here:')).toBeVisible()
  const stored = screen.getByText('Unknown toxin (UNKNOWN)').closest('div')
  expect(stored).toHaveTextContent('3.5 µg/kg')
  expect(screen.queryByText('Aflatoxin B1 (AFB1)', { selector: 'dt' })).not.toBeInTheDocument()
})

it('shows no read-only section when every saved result is writable', () => {
  renderForm({ mode: 'edit', initial: detail, stored: storedResults(detailRecord) })
  expect(screen.queryByText('Saved with this sample but not editable here:')).not.toBeInTheDocument()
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

it('keeps the input visible on a version conflict and offers Reload latest', async () => {
  const { onReload } = renderForm({ mode: 'edit', initial: detail, failure: { kind: 'conflict' } })
  const alert = screen.getByRole('alert')
  expect(within(alert).getByText('Someone else saved this sample first')).toBeVisible()
  expect(within(alert).getByText(/Reload the latest version to keep editing/)).toBeVisible()
  expect(screen.getByLabelText(/^Region/)).toHaveValue('Central')
  await userEvent.click(within(alert).getByRole('button', { name: 'Reload latest' }))
  expect(onReload).toHaveBeenCalledOnce()
})

it.each([
  ['denied', 'You do not have permission to save this sample.'], ['missing', 'This sample no longer exists.'],
  ['failed', 'Could not save the sample. Try again.'], ['expired', 'Your session has expired. Sign in again to continue.'],
] as const)('explains a %s failure', async (kind, message) => {
  const { onSignIn } = renderForm({ failure: { kind } })
  const alert = screen.getByRole('alert')
  expect(alert).toHaveTextContent(message)
  if (kind === 'expired') {
    await userEvent.click(within(alert).getByRole('button', { name: 'Sign in' }))
    expect(onSignIn).toHaveBeenCalledOnce()
  } else {
    expect(within(alert).queryByRole('button')).not.toBeInTheDocument()
  }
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
