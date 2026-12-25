import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { HomePage } from './HomePage'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('HomePage', () => {
  it('renders the hero and every home section without a dashboard link by default', () => {
    render(
      <MemoryRouter>
        <LocaleProvider>
          <HomePage />
        </LocaleProvider>
      </MemoryRouter>,
    )

    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Food science for a safer, sustainable future.' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Dashboard' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Data downloads' })).not.toBeInTheDocument()
  })

  it('renders the supplied dashboard link without a data downloads section', () => {
    render(<MemoryRouter><LocaleProvider><HomePage dashboardPath="/dashboard" /></LocaleProvider></MemoryRouter>)
    expect(screen.queryByRole('region', { name: 'Data downloads' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Export sample records' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/dashboard')
    expect(screen.getByRole('link', { name: /Explore Public Dashboard/ })).toHaveAttribute('href', '/dashboard')
  })
})
