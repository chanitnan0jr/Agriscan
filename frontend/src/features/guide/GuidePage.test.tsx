import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { AuthContext, type AuthContextValue, type AuthSession } from '../auth/auth'
import { labels } from './__fixtures__/labels'
import { GuidePage } from './GuidePage'

const session = { accessToken: 't', expiresIn: 60, user: { id: 1, email: 'a@example.invalid', name: 'A', role: 'researcher', must_change_password: false }, permissions: [] } satisfies AuthSession
const scroll = vi.fn()
beforeEach(() => { Element.prototype.scrollIntoView = scroll })
afterEach(() => { scroll.mockReset() })

function open(path: string, signedIn = false) {
  const auth: AuthContextValue = {
    session: signedIn ? session : null, initializing: false, restoreFailed: false, restoreSession: vi.fn(), login: vi.fn(async () => undefined), logout: vi.fn(async () => undefined),
    forgetSession: vi.fn(), replaceSession: vi.fn(), renameUser: vi.fn(), can: () => false,
  }
  return render(
    <MemoryRouter initialEntries={[path]}><LocaleProvider><AuthContext value={auth}><GuidePage labels={labels} /></AuthContext></LocaleProvider></MemoryRouter>,
  )
}

it('gives a guest every section, a table of contents and no API link', async () => {
  open('/guide')
  expect(screen.getByRole('heading', { level: 1, name: 'Guide' })).toBeVisible()
  const contents = screen.getByRole('navigation', { name: 'On this page' })
  const links = within(contents).getAllByRole('link')
  expect(links).toHaveLength(10)
  expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(links.map((link) => link.textContent))
  for (const heading of screen.getAllByRole('heading', { level: 2 })) expect(heading).toHaveClass('ws-heading')
  expect(screen.queryByRole('link', { name: 'API reference' })).not.toBeInTheDocument()

  const importing = within(contents).getByRole('link', { name: 'Importing a file' })
  expect(importing).toHaveAttribute('href', '/guide#import')
  await userEvent.click(importing)
  expect(importing).toHaveAttribute('aria-current', 'location')
  expect(screen.getByRole('heading', { name: 'Importing a file' })).toHaveFocus()
})

it('focuses the section named in a pasted address and links the API reference when signed in', () => {
  open('/guide#lod', true)
  expect(screen.getByRole('heading', { name: '<LOD and zero' })).toHaveFocus()
  expect(screen.getByRole('link', { name: 'API reference' })).toHaveAttribute('href', '/guide/api')
})
