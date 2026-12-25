import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import { UserFilters } from './UserFilters'

const changes = vi.fn()

function Host({ initial = '', locale = 'en' }: { initial?: string; locale?: Locale }) {
  const [criteria, setCriteria] = useState(() => new URLSearchParams(initial))
  return (
    <MemoryRouter>
      <LocaleContext value={{ locale, setLocale: () => undefined }}>
        <UserFilters criteria={criteria} onChange={(next, replace) => { changes(next.toString(), replace); setCriteria(next) }} />
        <button type="button" onClick={() => setCriteria(new URLSearchParams('search=back'))}>navigate</button>
        <button type="button" onClick={() => setCriteria(new URLSearchParams())}>reset</button>
      </LocaleContext>
    </MemoryRouter>
  )
}

const search = () => screen.getByRole('searchbox', { name: 'Search' })
const wait = () => act(async () => { vi.advanceTimersByTime(400) })

function setup(initial = '') {
  render(<Host initial={initial} />)
  return userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
}

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }))
afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
})

it('searches after a pause, resetting the page, without eating the space being typed', async () => {
  const user = setup('page=3')
  await user.type(search(), 'Mary ')
  expect(changes).not.toHaveBeenCalled()
  await wait()
  expect(changes).toHaveBeenLastCalledWith('search=Mary', true)
  expect(search()).toHaveValue('Mary ')
  await user.type(search(), 'Jane')
  await wait()
  expect(changes).toHaveBeenLastCalledWith('search=Mary+Jane', true)
})

it('searches at once on Enter, and only when something changed', async () => {
  const user = setup()
  await user.type(search(), 'Bee{Enter}')
  await user.type(search(), '{Enter}')
  await wait()
  expect(changes).toHaveBeenCalledExactlyOnceWith('search=Bee', true)
})

it('applies role and status at once, together with the text still being typed', async () => {
  const user = setup('page=2')
  await user.type(search(), 'Bee')
  await user.selectOptions(screen.getByRole('combobox', { name: 'Role' }), 'researcher')
  expect(changes).toHaveBeenLastCalledWith('search=Bee&role=researcher', false)
  await user.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'inactive')
  expect(changes).toHaveBeenLastCalledWith('search=Bee&role=researcher&status=inactive', false)
  await user.selectOptions(screen.getByRole('combobox', { name: 'Role' }), '')
  expect(changes).toHaveBeenLastCalledWith('search=Bee&status=inactive', false)
  await wait()
  expect(changes).toHaveBeenCalledTimes(3)
})

it('follows the URL and drops a pending search when the filters change from outside', async () => {
  const user = setup('search=old')
  expect(search()).toHaveValue('old')
  await user.type(search(), 'er')
  await user.click(screen.getByRole('button', { name: 'navigate' }))
  await wait()
  expect(search()).toHaveValue('back')
  expect(changes).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'reset' }))
  expect(search()).toHaveValue('')
})

it('labels each field, shows clear link when supplied, and speaks Thai', () => {
  render(
    <MemoryRouter>
      <LocaleContext value={{ locale: 'th', setLocale: () => undefined }}>
        <UserFilters criteria={new URLSearchParams('role=researcher')} clearTo="/users" onChange={changes} />
      </LocaleContext>
    </MemoryRouter>,
  )
  expect(screen.getByRole('region', { name: 'ตัวกรอง' })).toBeVisible()
  expect(screen.getByRole('searchbox', { name: 'ค้นหา' })).toBeVisible()
  expect(screen.getByRole('combobox', { name: 'บทบาท' })).toBeVisible()
  expect(screen.getByRole('combobox', { name: 'สถานะ' })).toBeVisible()
  expect(screen.getByRole('option', { name: 'ผู้ดูแลระบบ' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'ล้างตัวกรอง' })).toHaveAttribute('href', '/users')
})
