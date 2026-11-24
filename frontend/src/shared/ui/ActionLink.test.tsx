import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ActionLink } from './ActionLink'

describe('ActionLink', () => {
  it('renders primary variant by default without trailing className space', () => {
    render(<ActionLink href="#partners">Partners</ActionLink>)
    const link = screen.getByRole('link', { name: 'Partners' })
    expect(link).toHaveAttribute('href', '#partners')
    expect(link.className).toBe(
      'inline-flex min-h-11 items-center justify-center gap-2 rounded-full border px-6 py-2.5 text-sm font-semibold transition-colors border-brand bg-brand text-white hover:bg-brand-hover',
    )
  })

  it('renders outline variant and appends custom className', () => {
    render(
      <ActionLink href="#highlights" variant="outline" className="extra-class">
        Overview
      </ActionLink>,
    )
    const link = screen.getByRole('link', { name: 'Overview' })
    expect(link).toHaveAttribute('href', '#highlights')
    expect(link.className).toContain('text-brand hover:bg-brand hover:text-white')
    expect(link.className).toContain(' extra-class')
  })
})

