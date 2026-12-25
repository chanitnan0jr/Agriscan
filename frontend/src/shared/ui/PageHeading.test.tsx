import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { PageHeading } from './PageHeading'

it('renders the title with inline meta, the description, and actions in one header', () => {
  render(<PageHeading title="Samples" meta={<span>All lab samples</span>} description="Manage lab samples." className="extra"
    actions={<button type="button">Export</button>} />)
  const heading = screen.getByRole('heading', { level: 1, name: 'Samples' })
  expect(heading.parentElement).toHaveClass('ws-title-row')
  expect(heading.parentElement).toHaveTextContent('SamplesAll lab samples')
  const banner = heading.closest('header')
  expect(banner).toHaveClass('ws-page-heading', 'extra')
  expect(banner).toHaveTextContent('Manage lab samples.')
  expect(screen.getByRole('button', { name: 'Export' }).parentElement).toHaveClass('ws-header-actions')
  expect(document.title).toBe('Samples | AgriScan Pro')
})

it('omits the meta row, description and actions slot when they are not given', () => {
  render(<PageHeading title="Dashboard" />)
  const heading = screen.getByRole('heading', { level: 1, name: 'Dashboard' })
  const banner = heading.closest('header')
  expect(banner?.className).toBe('ws-page-heading')
  expect(heading.parentElement?.parentElement).toBe(banner)
  expect(banner?.querySelector('p')).toBeNull()
  expect(banner?.childElementCount).toBe(1)
})
