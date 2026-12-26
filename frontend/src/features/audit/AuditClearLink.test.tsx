import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import { AuditClearLink } from './AuditClearLink'

function Location() {
  const { pathname, search } = useLocation()
  return <output aria-label="url">{pathname + search}</output>
}

function open(locale: Locale = 'en') {
  const onCleared = vi.fn()
  render(
    <MemoryRouter initialEntries={['/audit?group=sign_in']}>
      <label>
        Sample
        <input />
      </label>
      <LocaleContext value={{ locale, setLocale: () => undefined }}>
        <AuditClearLink className="ws-control" onCleared={onCleared} />
      </LocaleContext>
      <Location />
    </MemoryRouter>,
  )
  const url = () => screen.getByRole('status', { name: 'url' }).textContent
  return { onCleared, url }
}

it('links to the log without filters and, on a click, calls onCleared and navigates there', async () => {
  const { onCleared, url } = open()
  const link = screen.getByRole('link', { name: 'Clear filters' })
  expect(link).toHaveAttribute('href', '/audit')
  expect(link).toHaveClass('ws-control')
  expect(link).toBeVisible()

  await userEvent.click(link)
  expect(onCleared).toHaveBeenCalledOnce()
  expect(url()).toBe('/audit')
})

it('keeps focus where it is on mousedown and does not clear or navigate before the click', async () => {
  const { onCleared, url } = open()
  const box = screen.getByLabelText('Sample')
  await userEvent.click(box)
  const link = screen.getByRole('link', { name: 'Clear filters' })

  const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })
  await act(async () => { link.dispatchEvent(down) })
  expect(down.defaultPrevented).toBe(true)
  expect(box).toHaveFocus()
  expect(onCleared).not.toHaveBeenCalled()
  expect(url()).toBe('/audit?group=sign_in')
})

it.each(['ctrlKey', 'metaKey', 'shiftKey', 'altKey'])('leaves this page alone when the click opens elsewhere (%s)', async (key) => {
  const { onCleared, url } = open()
  const link = screen.getByRole('link', { name: 'Clear filters' })
  link.addEventListener('click', (event) => event.preventDefault()) // jsdom cannot open a tab
  fireEvent.click(link, { [key]: true })
  expect(onCleared).not.toHaveBeenCalled()
  expect(url()).toBe('/audit?group=sign_in')
})

it('is named in Thai as well', () => {
  open('th')
  expect(screen.getByRole('link', { name: 'ล้างตัวกรอง' })).toHaveAttribute('href', '/audit')
})
