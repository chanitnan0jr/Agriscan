import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useLocale } from './locale'
import { LocaleProvider } from './LocaleProvider'

function Probe() {
  const { locale, setLocale } = useLocale()
  return (
    <div>
      <span data-testid="current-locale">{locale}</span>
      <button type="button" onClick={() => setLocale('th')}>to-th</button>
      <button type="button" onClick={() => setLocale('en')}>to-en</button>
    </div>
  )
}

describe('LocaleProvider', () => {
  it('defaults to English, updates document lang, and switches between TH and EN', async () => {
    const user = userEvent.setup()
    render(
      <LocaleProvider>
        <Probe />
      </LocaleProvider>,
    )

    expect(screen.getByTestId('current-locale')).toHaveTextContent('en')
    expect(document.documentElement.lang).toBe('en')

    await user.click(screen.getByRole('button', { name: 'to-th' }))
    expect(screen.getByTestId('current-locale')).toHaveTextContent('th')
    expect(document.documentElement.lang).toBe('th')

    await user.click(screen.getByRole('button', { name: 'to-en' }))
    expect(screen.getByTestId('current-locale')).toHaveTextContent('en')
    expect(document.documentElement.lang).toBe('en')
  })
})


describe('LocaleProvider persistence', () => {
  afterEach(() => vi.restoreAllMocks())

  it('keeps the chosen language across a reload, with <html lang> right on first render', async () => {
    const first = render(<LocaleProvider><Probe /></LocaleProvider>)
    await userEvent.click(screen.getByRole('button', { name: 'to-th' }))
    expect(window.localStorage.getItem('agriscan-locale')).toBe('th')
    first.unmount()
    document.documentElement.lang = 'en'
    render(<LocaleProvider><Probe /></LocaleProvider>)
    expect(screen.getByTestId('current-locale')).toHaveTextContent('th')
    expect(document.documentElement.lang).toBe('th')
  })

  it('ignores a stored value that is not a supported language', () => {
    window.localStorage.setItem('agriscan-locale', 'fr')
    render(<LocaleProvider><Probe /></LocaleProvider>)
    expect(screen.getByTestId('current-locale')).toHaveTextContent('en')
  })

  it('still works when storage is unavailable', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    render(<LocaleProvider><Probe /></LocaleProvider>)
    expect(screen.getByTestId('current-locale')).toHaveTextContent('en')
    await userEvent.click(screen.getByRole('button', { name: 'to-th' }))
    expect(write).toHaveBeenCalledWith('agriscan-locale', 'th')
    expect(screen.getByTestId('current-locale')).toHaveTextContent('th')
  })
})
