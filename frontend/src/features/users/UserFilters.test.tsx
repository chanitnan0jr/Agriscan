import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useSearchParams } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LocaleContext } from '../../shared/i18n/locale'
import { UserFilters } from './UserFilters'

const changes = vi.fn()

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

function Host() {
  const [params, setParams] = useSearchParams()
  if (slow) throw slow
  return (
    <LocaleContext value={{ locale: 'en', setLocale: () => undefined }}>
      <UserFilters criteria={params} onChange={(next, replace) => { changes(next.toString(), replace); setParams(next, { replace }) }} />
      <button type="button" onClick={() => setParams('search=back')}>navigate</button>
      <button type="button" onClick={() => setParams('')}>reset</button>
      <button type="button" onClick={() => setParams('search=old&status=active')}>same search</button>
    </LocaleContext>
  )
}

const search = () => screen.getByRole('searchbox', { name: 'Search' })
const wait = () => act(async () => { vi.advanceTimersByTime(400) })
const roleTrigger = (choice = 'All roles') => screen.getByLabelText(`Role: ${choice}`)
const statusTrigger = (choice = 'All statuses') => screen.getByLabelText(`Status: ${choice}`)

/** Open the list as a person does, then pick a visible choice. Closed radios stay hidden in jsdom. */
async function choose(user: ReturnType<typeof userEvent.setup>, trigger: HTMLElement, option: string) {
  await user.click(trigger)
  await user.click(screen.getByRole('radio', { name: option }))
}

function setup(initial = '') {
  render(
    <MemoryRouter initialEntries={[initial ? `/users?${initial}` : '/users']}>
      <Host />
    </MemoryRouter>,
  )
  return userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
}

beforeEach(() => {
  slow = undefined
  vi.useFakeTimers({ shouldAdvanceTime: true })
})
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
  expect(changes).toHaveBeenCalledExactlyOnceWith('search=Bee', true)
  await user.type(search(), '{Enter}')
  await wait()
  expect(changes).toHaveBeenCalledExactlyOnceWith('search=Bee', true)
})

it('applies role and status at once, together with the text still being typed', async () => {
  const user = setup('page=2')
  await user.type(search(), 'Bee')
  await choose(user, roleTrigger(), 'Researcher')
  expect(changes).toHaveBeenLastCalledWith('search=Bee&role=researcher', false)
  await choose(user, statusTrigger(), 'Inactive')
  expect(changes).toHaveBeenLastCalledWith('search=Bee&role=researcher&status=inactive', false)
  await choose(user, roleTrigger('Researcher'), 'All roles')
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

it('labels each field, shows clear link when supplied, and speaks Thai', async () => {
  render(
    <MemoryRouter>
      <LocaleContext value={{ locale: 'th', setLocale: () => undefined }}>
        <UserFilters criteria={new URLSearchParams('role=researcher')} clearTo="/users" onChange={changes} />
      </LocaleContext>
    </MemoryRouter>,
  )
  expect(screen.getByRole('region', { name: 'ตัวกรอง' })).toBeVisible()
  expect(screen.getByRole('searchbox', { name: 'ค้นหา' })).toBeVisible()
  expect(screen.getByLabelText('บทบาท: นักวิจัย')).toBeVisible()
  expect(screen.getByLabelText('บทบาท: นักวิจัย')).toHaveTextContent('นักวิจัย')
  expect(screen.getByLabelText('สถานะ: ทุกสถานะ')).toBeVisible()
  expect(screen.getByLabelText('สถานะ: ทุกสถานะ')).toHaveTextContent('ทุกสถานะ')
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  expect(screen.getByLabelText('บทบาท: นักวิจัย').closest('details')).not.toHaveAttribute('open')
  await userEvent.setup().click(screen.getByLabelText('บทบาท: นักวิจัย'))
  expect(screen.getByLabelText('บทบาท: นักวิจัย').closest('details')).toHaveAttribute('open')
  expect(within(screen.getByRole('group', { name: 'บทบาท' })).getByRole('radio', { name: 'ผู้ดูแลระบบ' })).toBeVisible()
  expect(screen.getByRole('link', { name: 'ล้างตัวกรอง' })).toHaveAttribute('href', '/users')
})

it('drops text that was not sent when a link leads to the same search or to the filters already shown', async () => {
  const user = setup('search=old')
  await user.type(search(), 'er')
  await user.click(screen.getByRole('button', { name: 'same search' }))
  await wait()
  expect(search()).toHaveValue('old')
  expect(statusTrigger('Active')).toHaveTextContent('Active')
  expect(statusTrigger('Active')).toHaveAccessibleName('Status: Active')

  await user.type(search(), 'er')
  await user.click(screen.getByRole('button', { name: 'same search' }))
  await wait()
  expect(search()).toHaveValue('old')
  expect(changes).not.toHaveBeenCalled()
})

it('waits until the last key, and sends nothing once the page is left', () => {
  // `fireEvent`, because `userEvent` lets real time pass between the keys and the pauses here are exact.
  const pass = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
  const { unmount } = render(<MemoryRouter><Host /></MemoryRouter>)
  fireEvent.change(search(), { target: { value: 'a' } })
  pass(200)
  fireEvent.change(search(), { target: { value: 'al' } })
  pass(200)
  expect(changes).not.toHaveBeenCalled()
  pass(200)
  expect(changes).toHaveBeenCalledExactlyOnceWith('search=al', true)

  fireEvent.change(search(), { target: { value: 'ali' } })
  unmount()
  pass(400)
  expect(changes).toHaveBeenCalledOnce()
})

it('stays on the open page of the list until the text really changes', async () => {
  const user = setup('search=old&page=3')
  await wait()
  await user.type(search(), ' ')
  await wait()
  expect(changes).not.toHaveBeenCalled()
  await user.type(search(), 'er')
  await wait()
  expect(changes).toHaveBeenCalledExactlyOnceWith('search=old+er', true)
})

it('builds each change on the one before it while the page still renders that', async () => {
  const user = setup()
  const finish = slowPage()
  await user.type(search(), 'ali')
  await wait()
  await choose(user, roleTrigger(), 'Researcher')
  expect(changes).toHaveBeenLastCalledWith('search=ali&role=researcher', false)
  expect(roleTrigger('Researcher')).toHaveTextContent('Researcher')
  expect(roleTrigger('Researcher')).toHaveAccessibleName('Role: Researcher')
  await choose(user, statusTrigger(), 'Inactive')
  expect(changes).toHaveBeenLastCalledWith('search=ali&role=researcher&status=inactive', false)
  expect(statusTrigger('Inactive')).toHaveTextContent('Inactive')
  expect(statusTrigger('Inactive')).toHaveAccessibleName('Status: Inactive')

  await finish()
  await wait()
  expect(search()).toHaveValue('ali')
  expect(roleTrigger('Researcher')).toHaveAccessibleName('Role: Researcher')
  expect(statusTrigger('Inactive')).toHaveAccessibleName('Status: Inactive')
  expect(changes).toHaveBeenCalledTimes(3)
})

it('takes a change back while the page still renders it', async () => {
  const user = setup()
  const finish = slowPage()
  await user.type(search(), 'ali')
  await wait()
  await user.clear(search())
  await wait()
  expect(changes.mock.calls).toEqual([['search=ali', true], ['', true]])

  await choose(user, roleTrigger(), 'Researcher')
  await choose(user, roleTrigger('Researcher'), 'All roles')
  expect(changes.mock.calls.slice(2)).toEqual([['role=researcher', false], ['', false]])
  await finish()
  expect(roleTrigger()).toHaveTextContent('All roles')
  expect(roleTrigger()).toHaveAccessibleName('Role: All roles')
})

it('keeps what is typed while the page still renders the last search', async () => {
  const user = setup()
  const finish = slowPage()
  await user.type(search(), 'ali')
  await wait()
  await user.type(search(), 'ce')
  await finish()
  expect(search()).toHaveValue('alice')
  await wait()
  expect(search()).toHaveValue('alice')
  await wait()
  expect(changes.mock.calls).toEqual([['search=ali', true], ['search=alice', true]])
})

it('uses the five roles in order and clears a selected role on navigation', async () => {
  const user = setup('role=head_researcher')
  expect(roleTrigger('Head researcher')).toHaveTextContent('Head researcher')
  expect(roleTrigger('Head researcher')).toHaveAccessibleName('Role: Head researcher')
  await user.click(roleTrigger('Head researcher'))
  const roles = within(screen.getByRole('group', { name: 'Role' }))
  expect(roles.getAllByRole('radio').map((option) => option.parentElement?.textContent)).toEqual([
    'All roles', 'Administrator', 'Head researcher', 'Researcher', 'Research assistant', 'General user',
  ])
  const arrive = slowPage()
  await user.click(roles.getByRole('radio', { name: 'Research assistant' }))
  expect(changes).toHaveBeenCalledExactlyOnceWith('role=research_assistant', false)
  expect(roleTrigger('Research assistant')).toHaveTextContent('Research assistant')
  expect(roleTrigger('Research assistant')).toHaveAccessibleName('Role: Research assistant')
  await arrive()
  await user.click(screen.getByRole('button', { name: 'navigate' }))
  expect(roleTrigger()).toHaveTextContent('All roles')
  expect(roleTrigger()).toHaveAccessibleName('Role: All roles')
  await wait()
  expect(changes).toHaveBeenCalledTimes(1)
})
