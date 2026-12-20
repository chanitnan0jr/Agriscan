import { render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('App', () => {
  it('composes LocaleProvider, AuthProvider, AppLayout and HomePage with the header visible over the hero', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 401 }))

    render(<App />)

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Unleash Global Food Security')
    const header = screen.getByRole('banner')
    expect(within(header).getByRole('button', { name: 'Toggle color theme' })).toBeVisible()
    await waitFor(() => expect(within(header).getByRole('button', { name: 'Sign in' })).toBeEnabled())
    expect(within(screen.getByRole('navigation', { name: 'Main navigation' })).getByRole('link', { name: 'Home' })).toHaveAttribute('href', '#main-content')
    expect(screen.getByRole('main')).not.toHaveFocus()
  })
})
