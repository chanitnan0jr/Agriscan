import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useMemo } from 'react'
import { Link, MemoryRouter, useNavigate, useSearchParams } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import { AuditFilters } from './AuditFilters'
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
  if (slow) throw slow
  const criteria = useMemo(() => parseAuditCriteria(params), [params])
  return (
    <>
      {criteria && (
        <AuditFilters criteria={criteria} token="token" onChange={(next) => { onChange(next); setParams(next) }} onRemoved={onRemoved} focusRequest={0} />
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

it('filters by a date range typed as dd/mm/yyyy', async () => {
  const { last } = open()
  await userEvent.type(screen.getByRole('textbox', { name: 'From date' }), '01022026')
  expect(last()).toBe('date_from=2026-02-01')
  await userEvent.type(screen.getByRole('textbox', { name: 'To date' }), '28022026')
  expect(last()).toBe('date_from=2026-02-01&date_to=2026-02-28')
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

  // A press on the link first takes the focus from the box, which sends the text.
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
