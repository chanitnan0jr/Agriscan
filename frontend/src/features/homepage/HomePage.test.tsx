import { act, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { HomePage } from './HomePage'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('HomePage', () => {
  it('observes hero section with rootMargin -1px, notifies visibility changes, ignores empty entries, and resets on unmount', () => {
    const disconnect = vi.fn()
    const observe = vi.fn()
    let observerCallback: IntersectionObserverCallback | undefined
    let capturedOptions: IntersectionObserverInit | undefined

    class FakeObserver {
      constructor(cb: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        observerCallback = cb
        capturedOptions = options
      }
      observe = observe
      disconnect = disconnect
      unobserve = vi.fn()
    }
    vi.stubGlobal('IntersectionObserver', FakeObserver)

    const onVisibility = vi.fn()
    const onVisibilityNext = vi.fn()
    const { rerender, unmount } = render(
      <LocaleProvider>
        <HomePage onHeroVisibilityChange={onVisibility} />
      </LocaleProvider>,
    )

    expect(observe).toHaveBeenCalledTimes(1)
    expect(capturedOptions).toEqual({ rootMargin: '-1px 0px 0px' })
    expect(screen.getByRole('heading', { level: 2, name: 'Food science for a safer, sustainable future.' })).toBeInTheDocument()

    act(() => {
      observerCallback?.([], {} as IntersectionObserver)
    })
    expect(onVisibility).not.toHaveBeenCalled()

    act(() => {
      observerCallback?.([{ isIntersecting: false } as IntersectionObserverEntry], {} as IntersectionObserver)
    })
    expect(onVisibility).toHaveBeenLastCalledWith(false)

    act(() => {
      observerCallback?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver)
    })
    expect(onVisibility).toHaveBeenLastCalledWith(true)

    rerender(
      <LocaleProvider>
        <HomePage onHeroVisibilityChange={onVisibilityNext} />
      </LocaleProvider>,
    )
    expect(disconnect).toHaveBeenCalledTimes(1)
    act(() => {
      observerCallback?.([{ isIntersecting: false } as IntersectionObserverEntry], {} as IntersectionObserver)
    })
    expect(onVisibilityNext).toHaveBeenLastCalledWith(false)

    unmount()
    expect(disconnect).toHaveBeenCalledTimes(2)
    expect(onVisibilityNext).toHaveBeenLastCalledWith(false)
  })

  it('skips creating IntersectionObserver when onHeroVisibilityChange is omitted', () => {
    const ctorSpy = vi.fn()
    vi.stubGlobal('IntersectionObserver', ctorSpy)

    render(
      <LocaleProvider>
        <HomePage />
      </LocaleProvider>,
    )

    expect(ctorSpy).not.toHaveBeenCalled()
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Data downloads' })).not.toBeInTheDocument()
  })

  it('renders the supplied export link below the existing hero', () => {
    render(<MemoryRouter><LocaleProvider><HomePage sampleExportPath="/samples/export" dashboardPath="/dashboard" /></LocaleProvider></MemoryRouter>)
    const hero = screen.getByRole('heading', { level: 1 })
    const link = screen.getByRole('link', { name: 'Export sample records' })
    expect(hero.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(link).toHaveAttribute('href', '/samples/export')
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/dashboard')
  })
})

