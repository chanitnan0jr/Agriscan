import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { LocaleProvider } from '../i18n/LocaleProvider'
import { LanguageSwitch } from './LanguageSwitch'

describe('LanguageSwitch', () => {
  it('switches locale between EN and TH with accessible fieldset legend and aria-pressed states', async () => {
    const user = userEvent.setup()
    render(
      <LocaleProvider>
        <LanguageSwitch />
      </LocaleProvider>,
    )

    expect(screen.getByRole('group', { name: 'Page language' })).toBeInTheDocument()
    const thBtn = screen.getByRole('button', { name: 'ภาษาไทย' })
    const enBtn = screen.getByRole('button', { name: 'English' })

    expect(enBtn).toHaveAttribute('aria-pressed', 'true')
    expect(enBtn).toHaveAttribute('lang', 'en')
    expect(thBtn).toHaveAttribute('aria-pressed', 'false')
    expect(thBtn).toHaveAttribute('lang', 'th')
    expect(enBtn).toHaveTextContent('EN')
    expect(thBtn).toHaveTextContent('TH')
    expect(enBtn.firstElementChild).toHaveAttribute('data-flag', 'en')
    expect(thBtn.firstElementChild).toHaveAttribute('data-flag', 'th')

    await user.click(thBtn)
    expect(thBtn).toHaveAttribute('aria-pressed', 'true')
    expect(enBtn).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('group', { name: 'ภาษาของหน้าเว็บ' })).toBeInTheDocument()

    await user.click(enBtn)
    expect(enBtn).toHaveAttribute('aria-pressed', 'true')
    expect(thBtn).toHaveAttribute('aria-pressed', 'false')
  })
})

