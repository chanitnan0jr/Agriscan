import { render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { GuideTable } from './GuideTable'

it('shows the caption in the guide and puts the table in a keyboard-focusable group, not a landmark', () => {
  render(
    <GuideTable label="Roles" head={['Task', 'Guest', 'Admin']} showCaption>
      <tr><th scope="row">Export</th><td>No</td><td>All</td></tr>
    </GuideTable>,
  )
  const group = screen.getByRole('group', { name: 'Roles' })
  expect(group.tagName).toBe('DIV')
  expect(group).toHaveClass('ws-table-scroll', 'guide-scroll')
  expect(group).toHaveAttribute('tabindex', '0')
  expect(screen.queryByRole('region')).not.toBeInTheDocument()

  const caption = screen.getByText('Roles')
  expect(caption.tagName).toBe('CAPTION')
  expect(caption).not.toHaveClass('sr-only')

  const table = within(group).getByRole('table', { name: 'Roles' })
  const headers = within(table).getAllByRole('columnheader')
  expect(headers.map((header) => header.textContent)).toEqual(['Task', 'Guest', 'Admin'])
  for (const header of headers) expect(header).toHaveAttribute('scope', 'col')
  expect(within(table).getByRole('rowheader', { name: 'Export' })).toHaveAttribute('scope', 'row')
  expect(within(table).getByRole('cell', { name: 'All' })).toBeVisible()
})

it('keeps the caption sr-only in the API reference when showCaption is false', () => {
  render(
    <GuideTable label="Parameters" head={['Name', 'Type']} showCaption={false}>
      <tr><th scope="row">page</th><td>integer</td></tr>
    </GuideTable>,
  )
  expect(screen.getByRole('group', { name: 'Parameters' })).toHaveAttribute('tabindex', '0')
  const caption = screen.getByText('Parameters')
  expect(caption.tagName).toBe('CAPTION')
  expect(caption).toHaveClass('sr-only')
  expect(within(screen.getByRole('table', { name: 'Parameters' })).getByRole('cell', { name: 'integer' })).toBeVisible()
})

it('defaults to an sr-only caption when showCaption is omitted', () => {
  render(
    <GuideTable label="Error codes" head={['Code', 'Meaning']}>
      <tr><th scope="row">INVALID</th><td>Bad input</td></tr>
    </GuideTable>,
  )
  expect(screen.getByText('Error codes')).toHaveClass('sr-only')
  expect(screen.getByRole('table', { name: 'Error codes' })).toHaveTextContent('Bad input')
})
