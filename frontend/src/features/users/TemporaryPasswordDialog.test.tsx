import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import { TemporaryPasswordDialog } from './TemporaryPasswordDialog'

function Host({ kind = 'created', locale = 'en' }: { kind?: 'created' | 'reset'; locale?: Locale }) {
  const [open, setOpen] = useState(false)
  return (
    <LocaleContext value={{ locale, setLocale: () => undefined }}>
      <button type="button" onClick={() => setOpen(true)}>opener</button>
      {open && <TemporaryPasswordDialog kind={kind} name="Bee" password="Kf3-temporary-9x" expiresAt="2026-01-05T03:04:00Z" onClose={() => setOpen(false)} />}
    </LocaleContext>
  )
}

afterEach(() => vi.restoreAllMocks())

async function open(props: Parameters<typeof Host>[0] = {}) {
  const user = userEvent.setup()
  render(<Host {...props} />)
  await user.click(screen.getByRole('button', { name: 'opener' }))
  return user
}

it('shows the password as selectable text with its expiry and says it cannot be shown again', async () => {
  await open()
  const dialog = screen.getByRole('dialog', { name: 'User created' })
  expect(dialog).toHaveAccessibleDescription(/Give this temporary password to Bee .* until 05\/01\/2026 10:04 .* cannot be shown again/)
  const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'Temporary password' })
  expect(field).toHaveValue('Kf3-temporary-9x')
  expect(field).toHaveAttribute('readonly')
  field.focus()
  fireEvent.focus(field)
  expect(field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? 0)).toBe('Kf3-temporary-9x')
  expect(window.localStorage.length + window.sessionStorage.length).toBe(0)
  expect(window.location.href).not.toContain('Kf3')
})

it('copies and announces it', async () => {
  const user = await open({ kind: 'reset' })
  expect(screen.getByRole('dialog', { name: 'Password reset' })).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Copy password' }))
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Copied to the clipboard.'))
  await expect(navigator.clipboard.readText()).resolves.toBe('Kf3-temporary-9x')
})

it.each([
  ['refuses', () => ({ writeText: () => Promise.reject(new Error('denied')) })],
  ['does not exist', () => undefined],
])('says so honestly when the clipboard %s', async (_, clipboard) => {
  const user = await open({ locale: 'th' })
  Object.defineProperty(navigator, 'clipboard', { configurable: true, get: clipboard })
  await user.click(screen.getByRole('button', { name: 'คัดลอกรหัสผ่าน' }))
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('คัดลอกไม่สำเร็จ'))
  expect(screen.getByRole('status')).not.toHaveTextContent('คัดลอกไปยังคลิปบอร์ดแล้ว')
})

const escape = () => fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))

it.each(['the Close button', 'Escape after copying'])('drops the password and returns focus on %s', async (way) => {
  const user = await open()
  if (way === 'the Close button') await user.click(screen.getByRole('button', { name: 'Close' }))
  else {
    await user.click(screen.getByRole('button', { name: 'Copy password' }))
    await screen.findByText('Copied to the clipboard.')
    escape()
  }
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.queryByDisplayValue('Kf3-temporary-9x')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'opener' })).toHaveFocus()
})

it('keeps a password that was not copied on screen through Escape, even when the browser closes the dialog anyway', async () => {
  const user = await open()
  const dialog = screen.getByRole('dialog')
  escape()
  expect(screen.getByRole('status')).toHaveTextContent('Copy the password first, or press Close.')
  dialog.removeAttribute('open')
  fireEvent(dialog, new Event('close'))
  expect(dialog).toHaveAttribute('open')
  expect(screen.getByRole('textbox', { name: 'Temporary password' })).toHaveValue('Kf3-temporary-9x')
  await user.click(screen.getByRole('button', { name: 'Copy password' }))
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Copied to the clipboard.'))
})

it('still holds the dialog after a failed copy', async () => {
  const user = await open({ locale: 'th' })
  Object.defineProperty(navigator, 'clipboard', { configurable: true, get: () => undefined })
  await user.click(screen.getByRole('button', { name: 'คัดลอกรหัสผ่าน' }))
  await screen.findByText(/คัดลอกไม่สำเร็จ/)
  escape()
  expect(screen.getByRole('dialog')).toBeVisible()
  expect(screen.getByRole('status')).toHaveTextContent('คัดลอกรหัสผ่านก่อน หรือกดปุ่มปิด')
})
