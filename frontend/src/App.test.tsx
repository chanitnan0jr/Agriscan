import { render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'

const faults = vi.hoisted(() => ({ header: false, auth: false }))

vi.mock('./app/AppHeader', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./app/AppHeader')>()
  const { createElement } = await import('react')
  return {
    ...actual,
    AppHeader: (props: Parameters<typeof actual.AppHeader>[0]) => {
      if (faults.header) throw new Error('header secret detail')
      return createElement(actual.AppHeader, props)
    },
  }
})

vi.mock('./features/auth/AuthProvider', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./features/auth/AuthProvider')>()
  const { createElement } = await import('react')
  return {
    ...actual,
    AuthProvider: (props: Parameters<typeof actual.AuthProvider>[0]) => {
      if (faults.auth) throw new Error('auth provider secret detail')
      return createElement(actual.AuthProvider, props)
    },
  }
})

afterEach(() => {
  vi.restoreAllMocks()
  faults.header = false
  faults.auth = false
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

  it('shows a message with Try again and Home when the header throws', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 401 }))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    faults.header = true
    render(<App />)
    const alert = screen.getByRole('alert')
    expect(within(alert).getByRole('heading', { level: 1, name: 'This page could not be opened' })).toBeVisible()
    expect(within(alert).getByRole('button', { name: 'Try again' })).toBeVisible()
    expect(within(alert).getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/')
    expect(screen.queryByText(/header secret detail/)).not.toBeInTheDocument()
    expect(screen.queryByRole('banner')).not.toBeInTheDocument()
    expect(document.title).toBe('This page could not be opened | AgriScan Pro')
  })

  it('shows the message in the chosen language when a provider throws', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 401 }))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    localStorage.setItem('agriscan-locale', 'th')
    faults.auth = true
    render(<App />)
    const alert = screen.getByRole('alert')
    expect(within(alert).getByRole('heading', { level: 1, name: 'ไม่สามารถเปิดหน้านี้ได้' })).toBeVisible()
    expect(within(alert).getByRole('button', { name: 'ลองใหม่' })).toBeVisible()
    expect(within(alert).getByRole('link', { name: 'หน้าแรก' })).toHaveAttribute('href', '/')
    expect(screen.queryByText(/auth provider secret detail/)).not.toBeInTheDocument()
    expect(document.title).toBe('ไม่สามารถเปิดหน้านี้ได้ | AgriScan Pro')
  })
})
