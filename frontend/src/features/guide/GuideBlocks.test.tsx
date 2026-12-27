import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { expect, it, vi } from 'vitest'
import { AuthContext, type AuthContextValue, type AuthSession } from '../auth/auth'
import { GuideBlocks } from './GuideBlocks'
import type { GuideBlock } from './guideContent'

const session = { accessToken: 't', expiresIn: 60, user: { id: 1, email: 'a@example.invalid', name: 'A', role: 'researcher', must_change_password: false }, permissions: [] } satisfies AuthSession

function draw(blocks: readonly GuideBlock[], signedIn = false, actions: readonly string[] = []) {
  const auth: AuthContextValue = {
    session: signedIn ? session : null, initializing: false, restoreFailed: false, restoreSession: vi.fn(), login: vi.fn(async () => undefined), logout: vi.fn(async () => undefined),
    forgetSession: vi.fn(), replaceSession: vi.fn(), renameUser: vi.fn(), can: (action) => actions.includes(action),
  }
  return render(<MemoryRouter><AuthContext value={auth}><GuideBlocks blocks={blocks} /></AuthContext></MemoryRouter>)
}

it('draws every kind of block as plain text', () => {
  draw([
    { kind: 'p', text: '<b>not markup</b>' },
    { kind: 'h', text: 'Heading' },
    { kind: 'note', text: 'Careful' },
    { kind: 'steps', items: ['first', 'second'] },
    { kind: 'list', items: ['one'] },
    { kind: 'table', caption: 'Cells', head: ['Key', 'Value', 'Extra'], rows: [['a', '1', '2']] },
  ])
  expect(screen.getByText('<b>not markup</b>')).toBeVisible()
  expect(screen.getByRole('heading', { level: 3, name: 'Heading' })).toBeVisible()
  expect(screen.getByText('Careful')).toBeVisible()
  const [ordered, unordered] = screen.getAllByRole('list')
  expect(ordered?.tagName).toBe('OL')
  expect(unordered?.tagName).toBe('UL')
  const group = screen.getByRole('group', { name: 'Cells' })
  expect(group).toHaveAttribute('tabindex', '0')
  expect(screen.queryByRole('region')).not.toBeInTheDocument()
  expect(within(group).getByText('Cells')).not.toHaveClass('sr-only')
  expect(within(group).getByRole('rowheader', { name: 'a' })).toBeVisible()
  expect(within(group).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['1', '2'])
})

const links: readonly GuideBlock[] = [
  { kind: 'link', to: '/dashboard', label: 'Everyone' },
  { kind: 'link', to: '/account', label: 'Signed in', needs: 'signedIn' },
  { kind: 'link', to: '/samples/import', label: 'Import', needs: ['sample:import_create', 'sample:import_results'] },
]

it('leaves out a page the reader cannot open', () => {
  draw(links)
  expect(screen.getByRole('link', { name: 'Everyone' })).toHaveAttribute('href', '/dashboard')
  expect(screen.getAllByRole('link')).toHaveLength(1)
  expect(screen.queryByText('Signed in')).not.toBeInTheDocument()
  expect(screen.queryByText('Import')).not.toBeInTheDocument()
})

it('links the pages the reader may open, with any one of the actions', () => {
  draw(links, true, ['sample:import_results'])
  expect(screen.getByRole('link', { name: 'Signed in' })).toHaveAttribute('href', '/account')
  expect(screen.getByRole('link', { name: 'Import' })).toHaveAttribute('href', '/samples/import')
})

it('leaves out a permission-gated link for a signed-in user without any of the needed permissions', () => {
  draw(links, true, ['sample:create'])
  expect(screen.getByRole('link', { name: 'Everyone' })).toBeVisible()
  expect(screen.getByRole('link', { name: 'Signed in' })).toBeVisible()
  expect(screen.queryByRole('link', { name: 'Import' })).not.toBeInTheDocument()
  expect(screen.getAllByRole('link')).toHaveLength(2)
})
