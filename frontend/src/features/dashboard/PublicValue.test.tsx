import type { ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
function th(locale: Locale, node: ReactNode) {
  return <LocaleContext value={{ locale, setLocale: () => undefined }}>{node}</LocaleContext>
}
import { PublicValue } from './PublicValue'

it('shows a published value, including zero', () => {
  render(th('en', <PublicValue value="0" />))
  expect(screen.getByText('0')).toBeVisible()
  expect(screen.queryByText('Withheld')).toBeNull()
})

it('shows a dash with an accessible withheld label for null, in both languages', () => {
  const { unmount } = render(th('en', <PublicValue value={null} />))
  expect(screen.getByText('Withheld')).toHaveClass('sr-only')
  expect(screen.getByTitle('Withheld')).toHaveTextContent('—')
  unmount()
  render(th('th', <PublicValue value={null} />))
  expect(screen.getByText('ปกปิด')).toHaveClass('sr-only')
})
