import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it } from 'vitest'
import { AuthContext } from '../features/auth/auth'
import { LocaleProvider } from '../shared/i18n/LocaleProvider'
import { AppLayout } from './AppLayout'

function renderLayout(headerHidden?: boolean, workspace?: { samplesWorkspace: boolean; showSamples: boolean }) {
  const layoutProps = headerHidden === undefined ? {} : { headerHidden }
  const layout = (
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
        <AppLayout {...layoutProps} {...workspace}>
          <div>page body</div>
        </AppLayout>
      </AuthContext>
    </LocaleProvider>
  )
  return render(<MemoryRouter initialEntries={[workspace ? '/samples' : '/']}>{layout}</MemoryRouter>)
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
    expect(header.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '#main-content')
    const main = screen.getByRole('main')
    expect(main).toHaveTextContent('page body')
    expect(main).toHaveAttribute('tabindex', '-1')
    expect(main).toHaveClass('flex-1')
    expect(main.parentElement).toHaveClass('min-h-screen')
    expect(main.parentElement?.className).toBe('flex min-h-screen flex-col bg-canvas text-body')
    expect(screen.queryByRole('navigation', { name: 'Workspace' })).not.toBeInTheDocument()
    expect(main).not.toHaveFocus()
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


it.each([
  { samplesWorkspace: true, showSamples: true, railVisible: true },
  { samplesWorkspace: true, showSamples: false, railVisible: false },
  { samplesWorkspace: false, showSamples: true, railVisible: false },
])('offsets the content and footer only when the workspace rail is visible', ({ railVisible, ...layout }) => {
  renderLayout(false, layout)
  const main = screen.getByRole('main')
  const rail = screen.queryByRole('navigation', { name: 'Workspace' })
  const footer = screen.getByRole('contentinfo')
  expect(main.parentElement?.classList.contains('samples-shell')).toBe(layout.samplesWorkspace)
  expect(main.classList.contains('sm:ml-16')).toBe(railVisible)
  expect(footer.parentElement?.classList.contains('sm:ml-16')).toBe(railVisible)
  if (!railVisible || !rail) {
    expect(rail).not.toBeInTheDocument()
    expect(main).toHaveClass('flex-1')
    return
  }
  expect(within(rail).getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/')
  expect(within(rail).getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/dashboard')
  const samples = within(rail).getByRole('link', { name: 'Samples' })
  expect(samples).toHaveClass('size-10')
  expect(samples).toHaveAttribute('aria-current', 'page')
})
