import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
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

