import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Outlet, MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import { ProcessApproval } from './ProcessApproval'
import type { ProcessLog, SampleDetail } from './samplesApi'

const states = ['registered', 'preparing', 'prepared', 'analyzing', 'recorded', 'completed']
const logsUpTo = (last: string): ProcessLog[] => states.slice(0, states.indexOf(last) + 1)
  .map((state) => ({ state, test_id: '', notes: '', conducted_by: 'Admin', performed_by: '', created_at: '2026-05-01T00:00:00Z' }))
const base: SampleDetail = {
  sample_id: 'A/B', sub_type: 'Rice', province: 'Bangkok', region: 'Central', district: '', food_feed_type: 'food', collection_date: null,
  received_at: '2026-05-01T00:00:00Z', status: 'in_progress', tested_toxin_count: 0, positive_toxin_count: 0, screening_result: null,
  additional_info: null, purpose: null, sample_type: null, processing_type: null, collected_by: null, recorded_by_id: 7, recorded_by_name: 'Researcher A',
  updated_at: 'v1', mycotoxin_results: [], process_logs: logsUpTo('preparing'),
}
const path = '/api/v1/samples/A%2FB/process-steps'

function problem(status: number, code: string, errors?: unknown) {
  return Response.json({ code, detail: 'detail', ...(errors ? { errors } : {}) }, { status })
}

function setup(detail: SampleDetail = base, { locale = 'en', failedRequest }: { locale?: Locale; failedRequest?: () => Response | Promise<Response> } = {}) {
  const onSaved = vi.fn()
  const onReload = vi.fn()
  const signInAgain = vi.fn()
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => failedRequest?.() ?? Response.json({ ...detail, updated_at: 'v2' }))
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  const ui = (current: SampleDetail, currentLocale: Locale = locale) => (
    <MemoryRouter>
      <LocaleContext value={{ locale: currentLocale, setLocale: () => undefined }}>
        <QueryClientProvider client={client}>
          <Routes>
            <Route element={<Outlet context={{ token: 'access', signInAgain }} />}>
              <Route index element={<ProcessApproval detail={current} onSaved={onSaved} onReload={onReload} />} />
            </Route>
          </Routes>
        </QueryClientProvider>
      </LocaleContext>
    </MemoryRouter>
  )
  const view = render(ui(detail))
  return { onSaved, onReload, signInAgain, request, rerender: (next: SampleDetail, nextLocale: Locale = locale) => view.rerender(ui(next, nextLocale)) }
}

const approveButton = () => screen.getByRole('button', { name: 'Approve step' })
const dialog = () => screen.getByRole('dialog', { name: 'Approve this step?' })

afterEach(() => vi.restoreAllMocks())

it('shows the current and next step with the next step description and optional fields, but no field for the account that records it', () => {
  setup()
  expect(screen.getByRole('heading', { level: 2, name: 'Approve next step' })).toBeVisible()
  expect(screen.getByText(/Current:/)).toHaveTextContent('Current: Preparing')
  expect(screen.getByText(/Next:/)).toHaveTextContent('Next: Prepared')
  expect(screen.getByText('Preparing process finished')).toBeVisible()
  expect(screen.getByLabelText('Test ID (optional)')).toHaveValue('')
  expect(screen.getByLabelText('Notes (optional)')).toHaveValue('')
  expect(screen.getByLabelText('Performed by (optional)')).toHaveValue('')
  expect(screen.getByLabelText('Performed by (optional)')).toHaveAttribute('maxlength', '255')
  expect(screen.getByLabelText('Performed by (optional)')).toHaveAccessibleDescription('Leave blank if you did this step yourself.')
  expect(screen.queryByLabelText(/name|conducted|account/i)).not.toBeInTheDocument()
  expect(screen.getByText(/Your account is recorded/)).toBeVisible()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('starts a sample without any step at registered', () => {
  setup({ ...base, process_logs: [] })
  expect(screen.getByText(/Current:/)).toHaveTextContent('Current: —')
  expect(screen.getByText(/Next:/)).toHaveTextContent('Next: Registered')
})

it('confirms first, then posts exactly the next step with the version, test id, performer and notes, and reports it', async () => {
  const user = userEvent.setup()
  const { request, onSaved } = setup()
  await user.type(screen.getByLabelText('Test ID (optional)'), ' T-7 ')
  await user.type(screen.getByLabelText('Performed by (optional)'), 'Khun Nok')
  await user.type(screen.getByLabelText('Notes (optional)'), 'ran twice')
  await user.click(approveButton())
  expect(request).not.toHaveBeenCalled()
  expect(dialog()).toHaveAccessibleDescription('Move sample A/B to "Prepared"? The step is recorded under your name and cannot be undone.')
  expect(within(dialog()).getByRole('button', { name: 'Cancel' })).toHaveFocus()
  await user.click(within(dialog()).getByRole('button', { name: 'Approve' }))
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce())
  expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ updated_at: 'v2' }))
  const [url, init] = request.mock.calls[0] ?? []
  expect(url).toBe(path)
  expect(init).toMatchObject({ method: 'POST' })
  expect(JSON.parse(String(init?.body))).toEqual({ state: 'prepared', updated_at: 'v1', test_id: 'T-7', performed_by: 'Khun Nok', notes: 'ran twice' })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  for (const label of ['Test ID (optional)', 'Performed by (optional)', 'Notes (optional)']) expect(screen.getByLabelText(label)).toHaveValue('')
})

it('announces the approval in a polite status region and moves focus to it', async () => {
  const user = userEvent.setup()
  setup()
  const region = screen.getByRole('status')
  expect(region).toBeEmptyDOMElement()
  await user.click(approveButton())
  await user.click(within(dialog()).getByRole('button', { name: 'Approve' }))
  await waitFor(() => expect(region).toHaveTextContent('Step approved: Prepared.'))
  expect(region).toHaveFocus()
})

it('does nothing when the confirmation is cancelled', async () => {
  const user = userEvent.setup()
  const { request } = setup()
  await user.click(approveButton())
  await user.click(within(dialog()).getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(request).not.toHaveBeenCalled()
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
})

it('blocks a second submit while the first is pending', async () => {
  const user = userEvent.setup()
  let release: (response: Response) => void = () => undefined
  const { request } = setup(base, { failedRequest: () => new Promise<Response>((resolve) => { release = resolve }) })
  await user.click(approveButton())
  const confirm = within(dialog()).getByRole('button', { name: 'Approve' })
  await user.click(confirm)
  const busy = within(dialog()).getByRole('button', { name: 'Approving…' })
  expect(busy).toBeDisabled()
  expect(within(dialog()).getByRole('button', { name: 'Cancel' })).toBeDisabled()
  await user.click(busy)
  expect(request).toHaveBeenCalledOnce()
  release(Response.json(base))
})

it('shows all done and no form once every step is completed', () => {
  setup({ ...base, status: 'completed', process_logs: logsUpTo('completed') })
  expect(screen.getByText('All process steps completed')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Approve step' })).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Test ID (optional)')).not.toBeInTheDocument()
})

it.each([
  ['PROCESS_STEP_OUT_OF_ORDER', 'The process moved on while you were looking. Only the next step can be approved.'],
  ['PROCESS_COMPLETE', 'This sample is already completed. Reload to see the full timeline.'],
  ['VERSION_CONFLICT', 'Someone else changed this sample first. Reload the latest version'],
])('gives %s its own message and a reload that keeps what was typed', async (code, message) => {
  const user = userEvent.setup()
  const { onReload, rerender } = setup(base, { failedRequest: () => problem(409, code) })
  await user.type(screen.getByLabelText('Test ID (optional)'), 'T-7')
  await user.type(screen.getByLabelText('Notes (optional)'), 'keep me')
  await user.click(approveButton())
  await user.click(within(dialog()).getByRole('button', { name: 'Approve' }))
  expect(await within(dialog()).findByRole('alert')).toHaveTextContent(message)
  await user.click(within(dialog()).getByRole('button', { name: 'Reload latest' }))
  expect(onReload).toHaveBeenCalledOnce()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  rerender({ ...base, updated_at: 'v9', process_logs: logsUpTo('prepared') })
  expect(screen.getByLabelText('Test ID (optional)')).toHaveValue('T-7')
  expect(screen.getByLabelText('Notes (optional)')).toHaveValue('keep me')
  expect(screen.getByText(/Next:/)).toHaveTextContent('Next: Analyzing')
  await user.click(approveButton())
  expect(within(dialog()).queryByRole('alert')).not.toBeInTheDocument()
})

it('sends the reloaded version after the page was refreshed', async () => {
  const user = userEvent.setup()
  const { request, rerender } = setup()
  rerender({ ...base, updated_at: 'v9' })
  await user.click(approveButton())
  await user.click(within(dialog()).getByRole('button', { name: 'Approve' }))
  await waitFor(() => expect(request).toHaveBeenCalledOnce())
  expect(JSON.parse(String(request.mock.calls[0]?.[1]?.body))).toMatchObject({ updated_at: 'v9' })
})

it('puts 422 field errors on the fields, closes the dialog and focuses the first bad field', async () => {
  const user = userEvent.setup()
  setup(base, {
    failedRequest: () => problem(422, 'SAMPLE_INVALID', [
      { field: 'test_id', code: 'INVALID_TEXT', message: 'bad' }, { field: 'notes', code: 'VALIDATION_ERROR', message: 'long' },
    ]),
  })
  await user.type(screen.getByLabelText('Notes (optional)'), 'x')
  await user.click(approveButton())
  await user.click(within(dialog()).getByRole('button', { name: 'Approve' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  const testId = screen.getByLabelText('Test ID (optional)')
  expect(testId).toBeInvalid()
  expect(testId).toHaveAccessibleDescription('This value contains characters that cannot be saved.')
  expect(testId).toHaveFocus()
  expect(screen.getByLabelText('Notes (optional)')).toHaveAccessibleDescription('This value is too long.')
  expect(screen.getByLabelText('Notes (optional)')).toHaveValue('x')
})

it('falls back to the server message for an unknown field error code', async () => {
  const user = userEvent.setup()
  setup(base, { failedRequest: () => problem(422, 'SAMPLE_INVALID', [{ field: 'notes', code: 'SOMETHING_NEW', message: 'server says no' }]) })
  await user.click(approveButton())
  await user.click(within(dialog()).getByRole('button', { name: 'Approve' }))
  await waitFor(() => expect(screen.getByLabelText('Notes (optional)')).toHaveAccessibleDescription('server says no'))
})

it('keeps the dialog open with a general message when a 422 names no field of the card', async () => {
  const user = userEvent.setup()
  setup(base, { failedRequest: () => problem(422, 'SAMPLE_INVALID', [{ field: 'state', code: 'INVALID_ENUM', message: 'bad state' }]) })
  await user.click(approveButton())
  await user.click(within(dialog()).getByRole('button', { name: 'Approve' }))
  expect(await within(dialog()).findByRole('alert')).toHaveTextContent('The step could not be approved. Check the fields and try again.')
})

it.each([
  [403, 'INSUFFICIENT_PERMISSION', 'Only administrators can approve process steps.'],
  [404, 'RESOURCE_NOT_FOUND', 'This sample no longer exists.'],
  [503, 'SERVICE_UNAVAILABLE', 'Could not approve the step. Try again.'],
])('explains a %i in the dialog and lets the user try again', async (status, code, message) => {
  const user = userEvent.setup()
  const { request } = setup(base, { failedRequest: () => problem(status, code) })
  await user.click(approveButton())
  await user.click(within(dialog()).getByRole('button', { name: 'Approve' }))
  expect(await within(dialog()).findByRole('alert')).toHaveTextContent(message)
  expect(within(dialog()).getByRole('button', { name: 'Approve' })).toBeEnabled()
  await user.click(within(dialog()).getByRole('button', { name: 'Approve' }))
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2))
})

it('asks the user to sign in again when the session expired', async () => {
  const user = userEvent.setup()
  const { signInAgain } = setup(base, { failedRequest: () => problem(401, 'UNAUTHENTICATED') })
  await user.click(approveButton())
  await user.click(within(dialog()).getByRole('button', { name: 'Approve' }))
  await waitFor(() => expect(signInAgain).toHaveBeenCalledOnce())
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('renders in Thai', async () => {
  const user = userEvent.setup()
  setup(base, { locale: 'th' })
  expect(screen.getByRole('heading', { name: 'อนุมัติขั้นตอนถัดไป' })).toBeVisible()
  expect(screen.getByText(/ปัจจุบัน:/)).toHaveTextContent('ปัจจุบัน: กำลังเตรียม')
  expect(screen.getByText(/ถัดไป:/)).toHaveTextContent('ถัดไป: เตรียมเสร็จ')
  expect(screen.getByText('กระบวนการเตรียมตัวอย่างเสร็จสิ้น')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'อนุมัติขั้นตอน' }))
  expect(screen.getByRole('dialog', { name: 'อนุมัติขั้นตอนนี้หรือไม่' })).toHaveAccessibleDescription(/A\/B.*เตรียมเสร็จ/)
})

it('renders the approval message in the current language and moves focus once per approval, not on language changes', async () => {
  const user = userEvent.setup()
  const { rerender } = setup(base, { failedRequest: () => Response.json({ ...base, updated_at: 'v3' }) })
  const region = screen.getByRole('status')
  expect(region).toHaveClass('sr-only')
  expect(region).not.toHaveFocus()

  await user.click(approveButton())
  await user.click(within(dialog()).getByRole('button', { name: 'Approve' }))
  expect(await screen.findByText('Step approved: Prepared.')).toHaveFocus()
  expect(region).toHaveClass('ws-notice')
  expect(region.textContent).toBe('Step approved: Prepared.')

  const afterFirst = { ...base, updated_at: 'v2', process_logs: logsUpTo('prepared') }
  rerender(afterFirst)
  const notes = screen.getByLabelText('Notes (optional)')
  await user.type(notes, 'draft')
  expect(notes).toHaveFocus()

  rerender(afterFirst, 'th')
  expect(region.textContent).toBe('อนุมัติขั้นตอนแล้ว: เตรียมเสร็จ')
  expect(notes).toHaveFocus()
  expect(region).not.toHaveFocus()

  rerender(afterFirst, 'en')
  expect(region.textContent).toBe('Step approved: Prepared.')
  expect(notes).toHaveFocus()

  await user.click(approveButton())
  await user.click(within(dialog()).getByRole('button', { name: 'Approve' }))
  await waitFor(() => expect(region.textContent).toBe('Step approved: Analyzing.'))
  expect(region).toHaveFocus()
})

it('localizes the last approval message on the completed view and does not refocus it on a language change', async () => {
  const user = userEvent.setup()
  const recorded = { ...base, process_logs: logsUpTo('recorded') }
  const { rerender } = setup(recorded, { failedRequest: () => Response.json({ ...recorded, updated_at: 'v3' }) })
  await user.click(approveButton())
  await user.click(within(dialog()).getByRole('button', { name: 'Approve' }))

  const region = await screen.findByText('Step approved: Completed.')
  expect(region).toHaveFocus()

  const completed: SampleDetail = { ...recorded, status: 'completed', updated_at: 'v2', process_logs: logsUpTo('completed') }
  rerender(completed)
  expect(screen.queryByRole('button', { name: 'Approve step' })).not.toBeInTheDocument()
  expect(screen.getByText('All process steps completed')).toBeVisible()
  expect(region.textContent).toBe('Step approved: Completed.')

  act(() => { region.blur() })
  expect(region).not.toHaveFocus()
  rerender(completed, 'th')
  expect(region.textContent).toBe('อนุมัติขั้นตอนแล้ว: เสร็จสิ้น')
  expect(region).not.toHaveFocus()
  expect(screen.getByText('ดำเนินการครบทุกขั้นตอนแล้ว')).toBeVisible()
})

it('drops the last confirmation when a later attempt conflicts and the page is reloaded', async () => {
  const user = userEvent.setup()
  const responses = [() => Response.json({ ...base, updated_at: 'v2' }), () => problem(409, 'VERSION_CONFLICT')]
  setup(base, { failedRequest: () => (responses.shift() as () => Response)() })
  await user.click(approveButton())
  await user.click(within(dialog()).getByRole('button', { name: 'Approve' }))
  expect(await screen.findByText('Step approved: Prepared.')).toHaveFocus()
  await user.click(approveButton())
  await user.click(within(dialog()).getByRole('button', { name: 'Approve' }))
  await user.click(await within(dialog()).findByRole('button', { name: 'Reload latest' }))
  expect(screen.queryByText('Step approved: Prepared.')).not.toBeInTheDocument()
})
