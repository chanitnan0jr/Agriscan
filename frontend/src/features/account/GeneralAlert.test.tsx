import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { failureText, LocaleContext } from '../../shared/i18n/locale'
import { GeneralAlert } from './GeneralAlert'

it.each(['expired', 'denied', 'rate', 'failed', 'missing', 'invalid'] as const)('announces a %s failure in both languages', (kind) => {
  for (const locale of ['en', 'th'] as const) {
    const view = render(<LocaleContext value={{ locale, setLocale: () => undefined }}><GeneralAlert kind={kind} onSignIn={() => undefined} /></LocaleContext>)
    expect(screen.getByRole('alert')).toHaveTextContent(failureText(kind, locale))
    view.unmount()
  }
})

it('offers to sign in again only for an expired session', async () => {
  const onSignIn = vi.fn()
  const view = render(<LocaleContext value={{ locale: 'en', setLocale: () => undefined }}><GeneralAlert kind="expired" onSignIn={onSignIn} /></LocaleContext>)
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(onSignIn).toHaveBeenCalledOnce()
  view.rerender(<LocaleContext value={{ locale: 'en', setLocale: () => undefined }}><GeneralAlert kind="failed" onSignIn={onSignIn} /></LocaleContext>)
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})
