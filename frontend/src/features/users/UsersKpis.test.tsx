import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import { UsersKpis } from './UsersKpis'

function server(active: number, inactive: number, researchers: number) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    const total = url.includes('role=researcher') ? researchers : url.includes('=inactive') ? inactive : active
    return Response.json({ data: [], total, page: 1, page_size: 1 })
  })
}

function open(locale: Locale = 'en', query = '') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <MemoryRouter>
      <LocaleContext value={{ locale, setLocale: () => undefined }}>
        <QueryClientProvider client={client}><UsersKpis token="token" criteria={new URLSearchParams(query)} /></QueryClientProvider>
      </LocaleContext>
    </MemoryRouter>,
  )
}

const nav = () => screen.getByRole('navigation', { name: 'Account summary' })
const card = (label: string) => screen.getByRole('link', { name: new RegExp('^' + label) })
const currentNames = () => screen.queryAllByRole('link').filter((link) => link.getAttribute('aria-current') === 'page').map((link) => link.textContent)

afterEach(() => vi.restoreAllMocks())

it('shows dashes while counting, then four clickable cards with 1-decimal shares and page_size preserved', async () => {
  server(22, 2, 18)
  open('en', 'page_size=50')
  expect(nav()).toHaveAttribute('aria-busy', 'true')
  expect(within(nav()).getAllByText('—')).toHaveLength(4)
  await waitFor(() => expect(nav()).toHaveAttribute('aria-busy', 'false'))
  expect(within(nav()).getAllByRole('link')).toHaveLength(4)
  expect(card('Total User')).toHaveTextContent('Total User24')
  expect(card('Total User')).toHaveAttribute('href', '/users?page_size=50')
  expect(card('Total User')).toHaveAttribute('aria-current', 'page')
  expect(card('Active User')).toHaveTextContent('Active User2291.7%')
  expect(card('Active User')).toHaveAttribute('href', '/users?page_size=50&status=active')
  expect(card('Inactive User')).toHaveTextContent('Inactive User28.3%')
  expect(card('Inactive User')).toHaveAttribute('href', '/users?page_size=50&status=inactive')
  expect(card('Researcher')).toHaveTextContent('Researcher1875.0%')
  expect(card('Researcher')).toHaveAttribute('href', '/users?page_size=50&role=researcher')
})

it.each([
  ['status=active', ['Active User']],
  ['status=inactive', ['Inactive User']],
  ['role=researcher', ['Researcher']],
  ['search=bee', []],
  ['role=administrator', []],
  ['role=researcher&status=active', []],
])('marks the matching active card for %s', async (query, expected) => {
  server(2, 1, 2)
  open('en', query)
  await waitFor(() => expect(screen.getByRole('navigation')).toHaveAttribute('aria-busy', 'false'))
  expect(currentNames().map((text) => expected.find((label) => text?.startsWith(label)))).toEqual(expected)
})

it('reports 0.0% in Thai for an empty directory', async () => {
  server(0, 0, 0)
  open('th')
  await waitFor(() => expect(card('ผู้ใช้ที่ใช้งานอยู่')).toHaveTextContent('ผู้ใช้ที่ใช้งานอยู่00.0%'))
  expect(card('ผู้ใช้ทั้งหมด')).toHaveTextContent('ผู้ใช้ทั้งหมด0')
  expect(card('ผู้ใช้ที่ปิดการใช้งาน')).toHaveTextContent('ผู้ใช้ที่ปิดการใช้งาน00.0%')
  expect(card('นักวิจัย')).toHaveTextContent('นักวิจัย00.0%')
})

it('keeps dashes and hides percentages when counting fails', async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'))
  open()
  await waitFor(() => expect(nav()).toHaveAttribute('aria-busy', 'false'))
  expect(within(nav()).getAllByText('—')).toHaveLength(4)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.queryByText(/%/)).not.toBeInTheDocument()
})
