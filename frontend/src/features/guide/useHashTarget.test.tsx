import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useHashTarget } from './useHashTarget'

const scroll = vi.fn()
beforeEach(() => { Element.prototype.scrollIntoView = scroll })
afterEach(() => { scroll.mockReset(); vi.useRealTimers() })

function Page() {
  useHashTarget()
  return (
    <>
      <Link to="#part">go</Link>
      <button type="button">Other control</button>
      <h2 id="part" tabIndex={-1}>Part</h2>
      <details id="box"><summary>Box</summary>inside</details>
    </>
  )
}

const open = (path: string) => render(<MemoryRouter initialEntries={[path]}><Page /></MemoryRouter>)

it('focuses the target of a pasted address and again when its link is pressed again', async () => {
  open('/g#part')
  const heading = screen.getByRole('heading', { name: 'Part' })
  expect(heading).toHaveFocus()
  expect(scroll).toHaveBeenCalledTimes(1)
  await userEvent.click(screen.getByRole('link', { name: 'go' }))
  expect(heading).toHaveFocus()
  expect(scroll).toHaveBeenCalledTimes(2)
})

it('opens a details target and focuses its summary', () => {
  open('/g#box')
  expect(screen.getByRole('group')).toHaveAttribute('open')
  expect(screen.getByText('Box')).toHaveFocus()
})

it.each(['/g', '/g#', '/g#missing'])('leaves focus alone at %s', (path) => {
  open(path)
  expect(document.body).toHaveFocus()
  expect(scroll).not.toHaveBeenCalled()
})

it('takes focus back when the browser moves it to the body after scrolling to the address', async () => {
  open('/g#part')
  const heading = screen.getByRole('heading', { name: 'Part' })
  heading.blur()
  await waitFor(() => expect(heading).toHaveFocus())
})

it('does not take focus back when the user moved it to another control', () => {
  vi.useFakeTimers()
  open('/g#part')
  const button = screen.getByRole('button', { name: 'Other control' })
  button.focus()
  expect(button).toHaveFocus()
  act(() => { vi.runAllTimers() })
  expect(button).toHaveFocus()
})
