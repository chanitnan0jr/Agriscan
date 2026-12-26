import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { Disclosure } from './Disclosure'

it('opens the panel, dismisses it from outside, and returns focus on Escape', async () => {
  const user = userEvent.setup()
  render(<>
    <Disclosure label="Customize view"><input aria-label="Search columns" /></Disclosure>
    <button type="button">Outside</button>
  </>)
  const trigger = screen.getByLabelText('Customize view')
  const details = trigger.closest('details')
  expect(details).not.toHaveAttribute('open')
  await user.click(trigger)
  await waitFor(() => expect(details).toHaveAttribute('open'))
  await user.click(screen.getByLabelText('Search columns'))
  await user.keyboard('{Escape}')
  expect(details).not.toHaveAttribute('open')
  expect(trigger).toHaveFocus()
  await user.click(trigger)
  await waitFor(() => expect(details).toHaveAttribute('open'))
  await user.click(screen.getByRole('button', { name: 'Outside' }))
  expect(details).not.toHaveAttribute('open')
})

it('uses the supplied visible trigger icon, keeps internal clicks open and removes listeners on unmount', async () => {
  const user = userEvent.setup()
  const listen = vi.spyOn(document, 'addEventListener')
  const unlisten = vi.spyOn(document, 'removeEventListener')
  const view = render(<Disclosure label="Row actions" className="row-menu" icon={<span>···</span>}>
    <button type="button">View details</button>
  </Disclosure>)
  const trigger = screen.getByLabelText('Row actions')
  const details = trigger.closest('details')
  expect(details).toHaveClass('ws-disclosure', 'row-menu')
  expect(trigger).toHaveTextContent('···')
  const clicks = listen.mock.calls.filter(([event]) => event === 'pointerdown')
  expect(clicks).toHaveLength(0)
  await user.click(trigger)
  await waitFor(() => expect(listen).toHaveBeenCalledWith('pointerdown', expect.any(Function)))
  const handler = listen.mock.calls.find(([event]) => event === 'pointerdown')?.[1]
  const close = listen.mock.calls.find(([event]) => event === 'keydown')?.[1]
  await user.click(screen.getByRole('button', { name: 'View details' }))
  expect(details).toHaveAttribute('open')
  view.unmount()
  expect(unlisten).toHaveBeenCalledWith('pointerdown', handler)
  expect(unlisten).toHaveBeenCalledWith('keydown', close)
  listen.mockRestore()
  unlisten.mockRestore()
})

it('says when it opens and when it closes', async () => {
  const user = userEvent.setup()
  const onOpenChange = vi.fn()
  render(<Disclosure label="Dates" onOpenChange={onOpenChange}><span>Body</span></Disclosure>)
  await user.click(screen.getByLabelText('Dates'))
  await waitFor(() => expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(true))
  await user.keyboard('{Escape}')
  await waitFor(() => expect(onOpenChange).toHaveBeenCalledTimes(2))
  expect(onOpenChange).toHaveBeenLastCalledWith(false)
})

it('appends triggerClassName to the summary class', () => {
  render(<Disclosure label="Pill" triggerClassName="ws-pill"><span>Body</span></Disclosure>)
  const trigger = screen.getByLabelText('Pill')
  expect(trigger).toHaveClass('ws-control', 'ws-pill')
  render(<Disclosure label="Plain"><span>Body</span></Disclosure>)
  expect(screen.getByLabelText('Plain').className).toBe('ws-control')
})
