import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { ApiExample } from './ApiExample'

afterEach(() => { vi.restoreAllMocks() })

it('shows JSON and copies exactly it, saying when that failed', async () => {
  const user = userEvent.setup()
  const write = vi.spyOn(navigator.clipboard, 'writeText')
  render(<LocaleProvider><ApiExample value={{ a: 1 }} label="createSample request" /></LocaleProvider>)
  expect(screen.getByLabelText('createSample request').textContent).toBe('{\n  "a": 1\n}')
  expect(screen.getByRole('status')).toHaveTextContent('')

  const button = screen.getByRole('button', { name: 'Copy: createSample request' })
  await user.click(button)
  expect(write).toHaveBeenCalledWith('{\n  "a": 1\n}')
  expect(screen.getByRole('status')).toHaveTextContent('Copied.')

  write.mockRejectedValueOnce(new Error('denied'))
  await user.click(button)
  expect(screen.getByRole('status')).toHaveTextContent('Could not copy.')
})
