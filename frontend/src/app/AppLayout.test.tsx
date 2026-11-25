import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { AuthContext } from '../features/auth/auth'
import { LocaleProvider } from '../shared/i18n/LocaleProvider'
import { AppLayout } from './AppLayout'

function renderLayout(headerHidden?: boolean) {
  const layoutProps = headerHidden === undefined ? {} : { headerHidden }
  return render(
    <LocaleProvider>
      <AuthContext
        value={{
          session: null,
          initializing: false,
          login: async () => undefined,
          forgetSession: () => undefined,
          logout: async () => undefined,
          can: () => false,
        }}
      >
        <AppLayout {...layoutProps}>
          <div>page body</div>
        </AppLayout>
      </AuthContext>
    </LocaleProvider>,
  )
}

beforeEach(() => {
  window.localStorage.clear()
})

describe('AppLayout', () => {
  it('renders skip link, header, main content, footer, and opens sign-in dialog by default', async () => {
    const user = userEvent.setup()
    renderLayout()

    expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveAttribute('href', '#main-content')
    const header = within(screen.getByRole('banner'))
    expect(header.getByRole('link', { name: 'Overview' })).toHaveAttribute('href', '#highlights')
    const main = screen.getByRole('main')
    expect(main).toHaveTextContent('page body')
    expect(main).toHaveAttribute('tabindex', '-1')
    expect(screen.getByRole('contentinfo')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(screen.getByRole('dialog')).toHaveAttribute('open')
  })

  it('hides AppHeader when headerHidden is true', () => {
    renderLayout(true)
    expect(screen.queryByRole('banner')).not.toBeInTheDocument()
    expect(screen.getByRole('main')).toHaveTextContent('page body')
    expect(screen.getByRole('contentinfo')).toBeInTheDocument()
  })
})

