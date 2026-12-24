import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { expect, it } from 'vitest'
import { LocaleContext } from '../../shared/i18n/locale'
import type { AuditEntry } from './auditApi'
import { AuditTable } from './AuditTable'

const admin = { id: 1, name: 'Admin', email: 'admin@lab.example' }
const base: AuditEntry = {
  id: 1, created_at: '2026-01-02T03:04:05Z', action: 'sample.update', group: 'sample', resource_type: 'sample', resource_id: 'A+B', resource_exists: true,
  actor: admin, target: null, metadata: { fields: { district: { from: 'Old', to: 'New' } }, test_id: 'T-9' },
}

function open(rows: AuditEntry[], focusId: number | null = null) {
  return render(
    <MemoryRouter>
      <LocaleContext value={{ locale: 'en', setLocale: () => undefined }}><AuditTable rows={rows} focusId={focusId} /></LocaleContext>
    </MemoryRouter>,
  )
}

const cells = () => within(screen.getAllByRole('row')[1] ?? document.body).getAllByRole('cell')

it('shows time, person, what happened and a link to the sample', () => {
  open([base])
  expect(screen.getByRole('rowheader')).toHaveTextContent('02/01/2026 10:04')
  expect(cells()[0]).toHaveTextContent('Adminadmin@lab.example')
  expect(cells()[1]).toHaveTextContent('Edited a sample: District')
  expect(screen.getByRole('link', { name: 'A+B' })).toHaveAttribute('href', '/samples/detail?sample_id=A%2BB')
})

it('opens and closes the changes from the keyboard', async () => {
  open([base])
  const user = userEvent.setup()
  const toggle = screen.getByRole('button', { name: 'Show details · 02/01/2026 10:04 · Edited a sample: District' })
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await user.tab()
  await user.tab()
  await user.tab()
  expect(toggle).toHaveFocus()
  await user.keyboard('{Enter}')
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  expect(toggle).toHaveAccessibleName(/^Hide details/)
  expect(screen.getByRole('row', { name: 'District Old New' })).toBeVisible()
  expect(screen.getByRole('term')).toHaveTextContent('Test ID')
  expect(screen.getByRole('definition')).toHaveTextContent('T-9')
  await user.keyboard('{Enter}')
  expect(screen.queryByRole('term')).not.toBeInTheDocument()
})

it.each([
  ['a password sign-in', { action: 'auth.sign_in', metadata: { method: 'password' } }],
  ['a failed sign-in', { action: 'auth.sign_in_failed', metadata: { method: 'password', reason: 'inactive' } }],
  ['a sign-out', { action: 'auth.sign_out', metadata: {} }],
  ['a removed temporary password', { action: 'account.temporary_password_cleared', metadata: { by: 'google_sign_in' } }],
  ['empty values only', { action: 'sample.create', metadata: { fields: { purpose: { from: null, to: '' } }, results: {} } }],
])('offers no details for %s, which the sentence already tells', (_, change) => {
  open([{ ...base, ...change }])
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
  expect(cells()).toHaveLength(4)
})

it('shows facts without a change table', async () => {
  open([{ ...base, metadata: { row_number: 3 } }])
  await userEvent.click(screen.getByRole('button'))
  expect(screen.getByRole('definition')).toHaveTextContent('3')
  expect(screen.queryByRole('columnheader', { name: 'Old value' })).not.toBeInTheDocument()
})

it.each([
  ['a created sample', 'sample.create', { fields: { district: { from: null, to: 'Muang' }, purpose: { from: null, to: null } }, results: { AFB1: { from: null, to: '<LOD' } } }, ['District Muang', 'AFB1 <LOD']],
  ['a deleted sample', 'sample.delete', { fields: { district: { from: 'Muang', to: null }, purpose: { from: '', to: null } }, results_deleted: { OTA: '0.5' } }, ['District Muang', 'OTA 0.5']],
])('shows one value column for %s', async (_, action, metadata, rows) => {
  open([{ ...base, action, metadata }])
  await userEvent.click(screen.getByRole('button'))
  const table = screen.getAllByRole('table')[1]
  if (!table) throw new Error('Expected the change table')
  expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Field', 'Value'])
  expect(within(table).getAllByRole('row').slice(1).map((row) => [...row.children].map((cell) => cell.textContent).join(' '))).toEqual(rows)
})

it('gives a long note the whole width', async () => {
  const note = 'n'.repeat(1000)
  open([{ ...base, metadata: { notes: note, test_id: 'T-1' } }])
  await userEvent.click(screen.getByRole('button'))
  const [long, short] = screen.getAllByRole('definition')
  expect(long).toHaveTextContent(note)
  expect(long?.parentElement).toHaveClass('audit-fact-wide')
  expect(short?.parentElement).not.toHaveClass('audit-fact-wide')
})

it('marks a failed sign-in in words', () => {
  open([{ ...base, action: 'auth.sign_in_failed', actor: null, resource_type: 'user', resource_id: '7', metadata: { method: 'password', reason: 'inactive' } }])
  expect(cells()[0]).toHaveTextContent('Not signed in')
  expect(screen.getByText('Failed')).toHaveAttribute('data-tone', 'flagged')
  expect(cells()[1]).toHaveTextContent('Sign-in with password: account is deactivated')
  expect(cells()[2]).toHaveTextContent('Account #7')
})

const bee = { id: 2, name: 'Bee', email: 'b+1@lab.example' }
const account = { resource_type: 'user', resource_id: '2', target: bee }

it.each([
  ['a sample that is gone, without a link', { resource_exists: false }, 'A+B', null],
  ['an export, with no item', { action: 'sample.export_records', resource_id: '', resource_exists: false }, '—', null],
  ['a deleted account, by its old address', { action: 'user.delete', resource_type: 'user', resource_id: '3', resource_exists: false, metadata: { email: 'gone@lab.example' } }, 'gone@lab.example', null],
  ['an existing account, linked to the users page', { action: 'user.update', ...account }, 'Bee', '/users?search=b%2B1%40lab.example'],
  ['an account that cannot be opened, by name', { action: 'user.update', ...account, resource_exists: false }, 'Bee', null],
  ['a dash for one\'s own account', { action: 'account.update', resource_type: 'user', resource_id: '1', target: admin }, '—', null],
])('shows %s', (_, change, text, href) => {
  open([{ ...base, ...change }])
  expect(cells()[2]).toHaveTextContent(text)
  if (href) expect(screen.getByRole('link', { name: text })).toHaveAttribute('href', href)
  else expect(screen.queryByRole('link')).not.toBeInTheDocument()
})

it('focuses the details button of the row it is told to', () => {
  open([base, { ...base, id: 2, action: 'sample.merge' }], 2)
  expect(screen.getByRole('button', { name: /sample\.merge/ })).toHaveFocus()
})
