import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { Preferences } from './Preferences'

it('switches language and theme through the shared controls', async () => {
  const toggle = vi.fn()
  const view = render(<LocaleProvider><Preferences theme={{ dark: false, toggle }} /></LocaleProvider>)
  const theme = screen.getByRole('switch', { name: 'Dark theme' })
  expect(theme).toHaveAttribute('aria-checked', 'false')
  expect(theme).toHaveTextContent('Off')
  await userEvent.click(theme)
  expect(toggle).toHaveBeenCalledOnce()
  view.rerender(<LocaleProvider><Preferences theme={{ dark: true, toggle }} /></LocaleProvider>)
  expect(theme).toHaveAttribute('aria-checked', 'true')
  expect(theme).toHaveTextContent('On')
  expect(screen.getByText('Language')).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'TH ภาษาไทย' }))
  expect(screen.getByRole('switch', { name: 'ธีมมืด' })).toHaveTextContent('เปิด')
})
