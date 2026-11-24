import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useTheme } from './useTheme'

function ThemeHarness() {
  const { dark, toggle } = useTheme()
  return (
    <div>
      <span data-testid="dark">{String(dark)}</span>
      <button type="button" onClick={toggle}>toggle</button>
    </div>
  )
}

beforeEach(() => {
  window.localStorage.clear()
  document.documentElement.classList.remove('app-dark')
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('useTheme', () => {
  it('reads saved dark and light preferences from localStorage and toggles persistence', async () => {
    const user = userEvent.setup()
    window.localStorage.setItem('agriscan-theme', 'dark')

    const { unmount } = render(<ThemeHarness />)
    expect(screen.getByTestId('dark')).toHaveTextContent('true')
    expect(document.documentElement.classList.contains('app-dark')).toBe(true)

    await user.click(screen.getByRole('button', { name: 'toggle' }))
    expect(screen.getByTestId('dark')).toHaveTextContent('false')
    expect(window.localStorage.getItem('agriscan-theme')).toBe('light')
    expect(document.documentElement.classList.contains('app-dark')).toBe(false)

    await user.click(screen.getByRole('button', { name: 'toggle' }))
    expect(window.localStorage.getItem('agriscan-theme')).toBe('dark')
    expect(document.documentElement.classList.contains('app-dark')).toBe(true)

    unmount()
    expect(document.documentElement.classList.contains('app-dark')).toBe(false)
  })

  it('respects saved light preference even when system prefers dark', () => {
    window.localStorage.setItem('agriscan-theme', 'light')
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn(() => ({ matches: true })),
    })

    render(<ThemeHarness />)
    expect(screen.getByTestId('dark')).toHaveTextContent('false')
  })

  it('falls back to prefers-color-scheme when storage is empty or throws', async () => {
    const user = userEvent.setup()
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn((query: string) => ({ matches: query === '(prefers-color-scheme: dark)' })),
    })
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })

    render(<ThemeHarness />)
    expect(screen.getByTestId('dark')).toHaveTextContent('true')

    await user.click(screen.getByRole('button', { name: 'toggle' }))
    expect(screen.getByTestId('dark')).toHaveTextContent('false')
  })

  it('defaults to light when matchMedia is unavailable and ignores unrecognized storage values', () => {
    window.localStorage.setItem('agriscan-theme', 'system')
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn((query: string) => ({ matches: query === '(prefers-color-scheme: dark)' })),
    })
    const first = render(<ThemeHarness />)
    expect(screen.getByTestId('dark')).toHaveTextContent('true')
    first.unmount()

    window.localStorage.clear()
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: undefined,
    })

    render(<ThemeHarness />)
    expect(screen.getByTestId('dark')).toHaveTextContent('false')
  })
})
