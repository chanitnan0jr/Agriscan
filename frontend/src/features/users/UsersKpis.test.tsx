import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import { UsersKpis } from './UsersKpis'

function server(active: number, inactive: number, administrators: number) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    const total = url.includes('role=') ? administrators : url.includes('=inactive') ? inactive : active
    return Response.json({ data: [], total, page: 1, page_size: 1 })
  })
}

function open(locale: Locale = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <LocaleContext value={{ locale, setLocale: () => undefined }}>
      <QueryClientProvider client={client}><UsersKpis token="token" /></QueryClientProvider>
    </LocaleContext>,
  )
}

const card = (label: string) => screen.getByText(label, { selector: 'dt' }).parentElement
const region = () => screen.getByRole('region')

afterEach(() => vi.restoreAllMocks())

it('shows dashes while counting, then the four counts in order with their shares', async () => {
  server(30, 10, 5)
  open()
  expect(region()).toHaveAttribute('aria-busy', 'true')
  expect(within(region()).getAllByText('—')).toHaveLength(4)
  await waitFor(() => expect(region()).toHaveAttribute('aria-busy', 'false'))
  expect(screen.getByRole('region', { name: 'Account summary' })).toBeVisible()
  expect(within(region()).getAllByRole('term').map((term) => term.textContent)).toEqual(['Total users', 'Active', 'Inactive', 'Administrators'])
  expect(card('Total users')).toHaveTextContent('40All registered accountsTotal')
  expect(card('Active')).toHaveTextContent('3075% of all accountsActive')
  expect(card('Inactive')).toHaveTextContent('1025% cannot sign inInactive')
  expect(card('Administrators')).toHaveTextContent('513% of all accountsAdmin')
  expect(['Total users', 'Active', 'Inactive', 'Administrators'].map((label) => card(label)?.getAttribute('data-tone')))
    .toEqual(['neutral', 'completed', 'flagged', 'in_progress'])
  expect(card('Administrators')).toHaveAttribute('data-highlight', 'true')
})

it('reports 0% in Thai for an empty directory', async () => {
  server(0, 0, 0)
  open('th')
  await waitFor(() => expect(card('ใช้งานอยู่')).toHaveTextContent('0% ของบัญชีทั้งหมด'))
  expect(card('ผู้ใช้ทั้งหมด')).toHaveTextContent('บัญชีที่ลงทะเบียนทั้งหมด')
})

it('keeps dashes and says nothing more when counting fails', async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'))
  open()
  await waitFor(() => expect(region()).toHaveAttribute('aria-busy', 'false'))
  expect(within(region()).getAllByText('—')).toHaveLength(4)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.queryByText(/%/)).not.toBeInTheDocument()
})
