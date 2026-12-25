import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { LocaleContext } from '../i18n/locale'
import { GateLoading, GateMessage } from './GateState'

it('announces the reason as the page heading with its optional action', () => {
  const { rerender } = render(<GateMessage title="Sign in first" action={<button type="button">Sign in</button>} />)
  expect(screen.getByRole('heading', { level: 1, name: 'Sign in first' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Sign in' })).toBeVisible()
  rerender(<GateMessage title="No access" />)
  expect(screen.getByRole('heading', { name: 'No access' })).toBeVisible()
  expect(document.title).toBe('No access | AgriScan Pro')
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})

it.each([['en', 'Loading…'], ['th', 'กำลังโหลด…']] as const)('shows a localized loading status (%s)', (locale, text) => {
  render(<LocaleContext value={{ locale, setLocale: () => undefined }}><GateLoading /></LocaleContext>)
  expect(screen.getByRole('status')).toHaveTextContent(text)
})
