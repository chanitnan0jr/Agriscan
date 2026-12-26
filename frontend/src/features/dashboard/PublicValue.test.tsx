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
  expect(screen.queryByText('No data')).toBeNull()
})

it('shows a dash with an accessible no-data label for a missing value, in both languages', () => {
  const { unmount } = render(th('en', <PublicValue value={null} />))
  expect(screen.getByText('No data')).toHaveClass('sr-only')
  expect(screen.getByTitle('No data')).toHaveTextContent('—')
  unmount()
  render(th('th', <PublicValue value={null} />))
  expect(screen.getByText('ไม่มีข้อมูล')).toHaveClass('sr-only')
  expect(screen.getByTitle('ไม่มีข้อมูล')).toHaveTextContent('—')
})
