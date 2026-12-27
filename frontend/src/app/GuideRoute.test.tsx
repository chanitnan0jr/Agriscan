import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { expect, it, vi } from 'vitest'
import { AuthContext, type AuthContextValue } from '../features/auth/auth'
import { LocaleContext, type Locale } from '../shared/i18n/locale'
import GuideRoute from './GuideRoute'

const guest: AuthContextValue = {
  session: null, initializing: false, restoreFailed: false, restoreSession: vi.fn(), login: vi.fn(async () => undefined), logout: vi.fn(async () => undefined),
  forgetSession: vi.fn(), replaceSession: vi.fn(), renameUser: vi.fn(), can: () => false,
}

it.each([['en', 'Guide', 'Add sample'], ['th', 'คู่มือ', 'เพิ่มตัวอย่าง']] as const)('draws the %s guide with that language\'s button names', (locale: Locale, title, button) => {
  render(<MemoryRouter><LocaleContext value={{ locale, setLocale: vi.fn() }}><AuthContext value={guest}><GuideRoute /></AuthContext></LocaleContext></MemoryRouter>)
  expect(screen.getByRole('heading', { level: 1, name: title })).toBeVisible()
  expect(screen.getAllByText(new RegExp(`“${button}”`)).length).toBeGreaterThan(0)
})
