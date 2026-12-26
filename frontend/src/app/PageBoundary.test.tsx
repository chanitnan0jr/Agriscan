import { Suspense, lazy, useState, type ReactNode } from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleContext, type Locale } from '../shared/i18n/locale'
import { PageBoundary } from './PageBoundary'

function Explode(): never {
  throw new Error('secret failure detail')
}

function Counter() {
  const [count, setCount] = useState(0)
  return <button type="button" onClick={() => setCount((value) => value + 1)}>{count}</button>
}

function silenceReactError() {
  return vi.spyOn(console, 'error').mockImplementation(() => {})
}

function draw(page: ReactNode) {
  const wrapper = ({ children }: { children: ReactNode }) => <LocaleContext value={{ locale: 'en', setLocale: () => undefined }}>{children}</LocaleContext>
  return render(page, { wrapper })
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('shows a message instead of a page that throws, keeping error details off the page', () => {
  silenceReactError()
  const view = draw(<PageBoundary><Explode /></PageBoundary>)
  const alert = screen.getByRole('alert')
  expect(within(alert).getByRole('heading', { level: 1, name: 'This page could not be opened' })).toBeVisible()
  expect(within(alert).getByRole('button', { name: 'Try again' })).toBeVisible()
  expect(within(alert).getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/')
  expect(screen.queryByText(/secret failure detail/)).not.toBeInTheDocument()
  expect(document.title).toBe('This page could not be opened | AgriScan Pro')
  view.unmount()
  expect(document.title).toBe('CoE-GFS | AgriScan Pro')
})

it('reloads the page from the server when Try again is chosen', async () => {
  silenceReactError()
  draw(<PageBoundary><Explode /></PageBoundary>)
  const reload = vi.fn()
  vi.stubGlobal('location', { reload })
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(reload).toHaveBeenCalledOnce()
})

it('leaves out the home link when asked, as on the forced-password screen', () => {
  silenceReactError()
  draw(<PageBoundary showHomeLink={false}><Explode /></PageBoundary>)
  const alert = screen.getByRole('alert')
  expect(within(alert).getByRole('button', { name: 'Try again' })).toBeVisible()
  expect(within(alert).queryByRole('link')).not.toBeInTheDocument()
})

it('speaks Thai, also when the language is changed while the message is there', async () => {
  silenceReactError()
  function Page() {
    const [locale, setLocale] = useState<Locale>('en')
    return (
      <LocaleContext value={{ locale, setLocale }}>
        <button type="button" onClick={() => setLocale('th')}>TH</button>
        <PageBoundary><Explode /></PageBoundary>
      </LocaleContext>
    )
  }
  render(<Page />)
  const alert = screen.getByRole('alert')
  expect(within(alert).getByRole('heading', { level: 1, name: 'This page could not be opened' })).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'TH' }))
  expect(within(alert).getByRole('heading', { level: 1, name: 'ไม่สามารถเปิดหน้านี้ได้' })).toBeVisible()
  expect(within(alert).getByRole('button', { name: 'ลองใหม่' })).toBeVisible()
  expect(within(alert).getByRole('link', { name: 'หน้าแรก' })).toHaveAttribute('href', '/')
  expect(document.title).toBe('ไม่สามารถเปิดหน้านี้ได้ | AgriScan Pro')
})

it('catches a page whose lazy import is rejected', async () => {
  silenceReactError()
  const Rejected = lazy(() => Promise.reject(new Error('secret chunk failure')))
  draw(<PageBoundary><Suspense fallback={<p>loading page</p>}><Rejected /></Suspense></PageBoundary>)
  const alert = await screen.findByRole('alert')
  expect(within(alert).getByRole('heading', { level: 1, name: 'This page could not be opened' })).toBeVisible()
  expect(screen.queryByText(/secret chunk failure/)).not.toBeInTheDocument()
})

it('clears the error only when the address changes and keeps a healthy page mounted', async () => {
  silenceReactError()
  const view = draw(<PageBoundary resetKey="/samples?province=Bangkok"><Counter /></PageBoundary>)
  await userEvent.click(screen.getByRole('button', { name: '0' }))
  expect(screen.getByRole('button', { name: '1' })).toBeVisible()
  view.rerender(<PageBoundary resetKey="/samples?province=ChiangMai"><Counter /></PageBoundary>)
  expect(screen.getByRole('button', { name: '1' })).toBeVisible()
  view.rerender(<PageBoundary resetKey="/samples?province=ChiangMai"><Counter /></PageBoundary>)
  expect(screen.getByRole('button', { name: '1' })).toBeVisible()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()

  view.rerender(<PageBoundary resetKey="/account"><Explode /></PageBoundary>)
  expect(screen.getByRole('alert')).toBeVisible()
  view.rerender(<PageBoundary resetKey="/account"><p>same address body</p></PageBoundary>)
  expect(screen.getByRole('alert')).toBeVisible()
  expect(screen.queryByText('same address body')).not.toBeInTheDocument()
  view.rerender(<PageBoundary resetKey="/guide"><p>next page body</p></PageBoundary>)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.getByText('next page body')).toBeVisible()
  expect(document.title).toBe('CoE-GFS | AgriScan Pro')
})
