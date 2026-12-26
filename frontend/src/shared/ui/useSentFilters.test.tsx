import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useMemo, useState } from 'react'
import { Link, MemoryRouter, useLocation, useNavigate } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { useSentFilters } from './useSentFilters'

const outside = vi.fn<(filters: string) => void>()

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

function Form({ criteria }: { criteria: URLSearchParams }) {
  const navigate = useNavigate()
  const [, rerender] = useState(0)
  const [shown, send] = useSentFilters(criteria, (filters) => outside(filters.toString()))
  const change = (filters: string) => send(new URLSearchParams(filters), () => navigate(`?${filters}`))
  return (
    <>
      <output aria-label="shown">{shown.toString()}</output>
      <button type="button" onClick={() => change('group=export')}>send export</button>
      <button type="button" onClick={() => change('group=sign_in&date_from=2026-02-01&user_id=2')}>send three</button>
      <button type="button" onClick={() => navigate(-1)}>back</button>
      <button type="button" onClick={() => rerender((count) => count + 1)}>rerender</button>
    </>
  )
}

function Page() {
  const { search } = useLocation()
  if (slow) throw slow
  // Like the real pages, it puts the filters in an order of its own.
  const criteria = useMemo(() => new URLSearchParams([...new URLSearchParams(search)].reverse()), [search])
  return (
    <>
      <output aria-label="url">{search}</output>
      <Form criteria={criteria} />
      <Link to="?group=import">import</Link>
      <Link to="?">clear</Link>
    </>
  )
}

function open(search: string) {
  render(<MemoryRouter initialEntries={[`/audit${search}`]}><Page /></MemoryRouter>)
  const text = (name: string) => screen.getByRole('status', { name }).textContent
  return {
    press: (name: string) => userEvent.click(screen.getByRole('button', { name })),
    follow: (name: string) => userEvent.click(screen.getByRole('link', { name })),
    shown: () => text('shown'),
    url: () => text('url'),
  }
}

beforeEach(() => {
  slow = undefined
  outside.mockClear()
})

it('shows the newest change at once, and stays quiet when it arrives with the fields in another order', async () => {
  const { press, shown, url } = open('')
  const finish = slowPage()
  await press('send export')
  expect(shown()).toBe('group=export')
  await press('send three')
  expect(shown()).toBe('group=sign_in&date_from=2026-02-01&user_id=2')
  expect(url()).toBe('')

  await finish()
  expect(url()).toBe('?group=sign_in&date_from=2026-02-01&user_id=2')
  expect(shown()).toBe('user_id=2&date_from=2026-02-01&group=sign_in')
  expect(outside).not.toHaveBeenCalled()
})

it('reports each link and Back once, also a link to the filters already shown', async () => {
  const { press, follow, shown } = open('?group=import')
  await follow('import')
  expect(outside.mock.calls).toEqual([['group=import']])
  await press('send export')
  await follow('import')
  expect(shown()).toBe('group=import')
  await press('back')
  expect(shown()).toBe('group=export')
  await press('rerender')
  expect(outside.mock.calls).toEqual([['group=import'], ['group=import'], ['group=export']])
})

it('gives way to Back or a link that follows a change before it has arrived', async () => {
  const { press, follow, shown, url } = open('?group=import')
  const finishBack = slowPage()
  await press('send export')
  await press('back')
  await finishBack()
  expect(url()).toBe('?group=import')
  expect(shown()).toBe('group=import')
  expect(outside.mock.calls).toEqual([['group=import']])

  const finishLink = slowPage()
  await press('send export')
  await follow('clear')
  await finishLink()
  expect(url()).toBe('')
  expect(shown()).toBe('')
  expect(outside.mock.calls).toEqual([['group=import'], ['']])
})
