import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import ForgotPasswordPage from './ForgotPasswordPage'

/** Answers the question of the page with `enabled`, then the request itself with `answers` in turn. */
function serve(enabled: boolean, ...answers: (Response | Error | Promise<Response>)[]) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (_, init) => {
    if (init?.method !== 'POST') return Response.json({ enabled })
    const answer = answers.shift()
    if (answer instanceof Error || !answer) throw answer ?? new Error('unexpected request')
    return answer
  })
}

function open(locale: Locale = 'en') {
  return render(
    <LocaleContext value={{ locale, setLocale: () => undefined }}><ForgotPasswordPage /></LocaleContext>,
  )
}

const accepted = () => new Response(null, { status: 202 })

afterEach(() => vi.restoreAllMocks())

it.each([
  ['en', 'Forgot your password', 'Email address', 'Send the link', 'Check your email', 'If a@lab.example has an account, a link is on its way. It works once, for 30 minutes.'],
  ['th', 'ลืมรหัสผ่าน', 'อีเมล', 'ส่งลิงก์', 'ตรวจอีเมลของคุณ', 'ถ้า a@lab.example มีบัญชีอยู่ ลิงก์กำลังไปถึง ใช้ได้ครั้งเดียวภายใน 30 นาที'],
] as const)('asks for the address, sends it once and says what comes next (%s)', async (locale, title, label, send, sentTitle, sent) => {
  let release: (response: Response) => void = () => undefined
  const request = serve(true, new Promise<Response>((resolve) => { release = resolve }))
  open(locale)
  expect(screen.getByRole('heading', { level: 1, name: title })).toBeVisible()
  const input = await screen.findByRole('textbox', { name: new RegExp(`^${label}`) })
  expect(input).toHaveAttribute('autocomplete', 'username')
  await userEvent.type(input, 'a@lab.example')
  await userEvent.click(screen.getByRole('button', { name: send }))
  const busy = screen.getByRole('button', { name: /…$/ })
  expect(busy).toBeDisabled()
  expect(busy).toHaveAttribute('aria-busy', 'true')
  fireEvent.submit(screen.getByRole('form', { name: title }))
  release(accepted())
  expect(await screen.findByText(sent)).toBeVisible()
  expect(screen.getByRole('heading', { level: 2, name: sentTitle })).toHaveFocus()
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  expect(request.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1)
})

it('lets the person ask again', async () => {
  serve(true, accepted())
  open()
  await userEvent.type(await screen.findByRole('textbox'), 'a@lab.example{Enter}')
  await userEvent.click(await screen.findByRole('button', { name: 'Use another address or ask again' }))
  expect(screen.getByRole('textbox')).toHaveValue('')
  expect(screen.getByText(/^Enter the email address of your account/)).toBeVisible()
})

it.each(['', 'somchai', 'somchai@'])('refuses %j before it is sent', async (typed) => {
  const request = serve(true)
  open()
  const input = await screen.findByRole('textbox')
  if (typed) await userEvent.type(input, typed)
  await userEvent.click(screen.getByRole('button', { name: 'Send the link' }))
  expect(input).toHaveAccessibleDescription('Enter a complete email address.')
  expect(input).toHaveFocus()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(request).toHaveBeenCalledOnce()
})

it.each([
  [Response.json({ code: 'RATE_LIMIT_EXCEEDED' }, { status: 429 }), 'Too many requests. Wait a minute and try again.'],
  [Response.json({ code: 'SERVICE_UNAVAILABLE' }, { status: 503 }), 'Something went wrong. Try again.'],
  [new TypeError('offline'), 'Something went wrong. Try again.'],
])('says why sending failed and lets the person try again', async (failure, message) => {
  serve(true, failure, accepted())
  open()
  await userEvent.type(await screen.findByRole('textbox'), 'a@lab.example')
  await userEvent.click(screen.getByRole('button', { name: 'Send the link' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(message)
  expect(screen.getByRole('textbox')).toHaveValue('a@lab.example')
  expect(screen.getByRole('textbox')).not.toHaveAttribute('aria-invalid')
  await userEvent.click(screen.getByRole('button', { name: 'Send the link' }))
  expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeVisible()
})

it.each([
  ['en', 'This site cannot send email yet. Ask an administrator to reset your password.'],
  ['th', 'เว็บไซต์นี้ยังส่งอีเมลไม่ได้ กรุณาให้ผู้ดูแลระบบรีเซ็ตรหัสผ่านให้'],
] as const)('says whom to ask where the server sends no email (%s)', async (locale, message) => {
  serve(false)
  open(locale)
  expect(screen.getByRole('status')).toBeVisible()
  expect(await screen.findByText(message)).toBeVisible()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
})

it('offers the form when the question itself fails, and drops the question when the page is left', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('offline'))
  open().unmount()
  const first = request.mock.calls[0]?.[1]?.signal
  await waitFor(() => expect(first?.aborted).toBe(true))
  request.mockRejectedValueOnce(new TypeError('offline'))
  open()
  expect(await screen.findByRole('textbox')).toBeVisible()
})
