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
  const left = listen.mock.calls.find(([event]) => event === 'focusout')?.[1]
  await user.click(screen.getByRole('button', { name: 'View details' }))
  expect(details).toHaveAttribute('open')
  view.unmount()
  expect(unlisten).toHaveBeenCalledWith('pointerdown', handler)
  expect(unlisten).toHaveBeenCalledWith('keydown', close)
  expect(unlisten).toHaveBeenCalledWith('focusout', left)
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

it('closes when Tab moves the focus to another control and leaves that focus where it went', async () => {
  const user = userEvent.setup()
  const onOpenChange = vi.fn()
  render(<>
    <Disclosure label="Dates" onOpenChange={onOpenChange}>
      <input aria-label="From" />
      <input aria-label="To" />
    </Disclosure>
    <button type="button">After</button>
  </>)
  const trigger = screen.getByLabelText('Dates')
  const details = trigger.closest('details')
  await user.click(trigger)
  await waitFor(() => expect(details).toHaveAttribute('open'))
  await user.click(screen.getByLabelText('To'))
  expect(screen.getByLabelText('To')).toHaveFocus()
  await user.tab()
  expect(screen.getByRole('button', { name: 'After' })).toHaveFocus()
  expect(details).not.toHaveAttribute('open')
  expect(onOpenChange).toHaveBeenLastCalledWith(false)
  await user.click(trigger)
  await waitFor(() => expect(details).toHaveAttribute('open'))
  expect(screen.getByLabelText('From')).toBeVisible()
})

it('stays open while Tab moves between its own controls', async () => {
  const user = userEvent.setup()
  render(<>
    <Disclosure label="Dates">
      <input aria-label="From" />
      <input aria-label="To" />
    </Disclosure>
    <button type="button">After</button>
  </>)
  const trigger = screen.getByLabelText('Dates')
  const details = trigger.closest('details')
  await user.click(trigger)
  await waitFor(() => expect(details).toHaveAttribute('open'))
  await user.tab()
  expect(screen.getByLabelText('From')).toHaveFocus()
  expect(details).toHaveAttribute('open')
  await user.tab()
  expect(screen.getByLabelText('To')).toHaveFocus()
  expect(details).toHaveAttribute('open')
})

it('closes nothing when focus leaves with no new target', async () => {
  const user = userEvent.setup()
  render(<>
    <Disclosure label="Dates"><input aria-label="From" /></Disclosure>
    <button type="button">After</button>
  </>)
  const trigger = screen.getByLabelText('Dates')
  const details = trigger.closest('details')
  await user.click(trigger)
  await waitFor(() => expect(details).toHaveAttribute('open'))
  const field = screen.getByLabelText('From')
  await user.click(field)
  field.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }))
  expect(details).toHaveAttribute('open')
  expect(field).toHaveFocus()
})

it.each([
  ['a press beside it', async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('button', { name: 'After' }))
  }],
  ['Escape', async (user: ReturnType<typeof userEvent.setup>) => {
    await user.keyboard('{Escape}')
  }],
  ['Tab', async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByLabelText('From'))
    await user.tab()
  }],
] as const)('sets itself closed after %s, so a later open starts from closed', async (_way, leave) => {
  const user = userEvent.setup()
  const onOpenChange = vi.fn()
  render(<>
    <Disclosure label="Dates" onOpenChange={onOpenChange}>
      <input aria-label="From" />
    </Disclosure>
    <button type="button">After</button>
  </>)
  const trigger = screen.getByLabelText('Dates')
  const details = trigger.closest('details')
  await user.click(trigger)
  await waitFor(() => expect(details).toHaveAttribute('open'))
  await leave(user)
  expect(details).not.toHaveAttribute('open')
  expect(onOpenChange).toHaveBeenLastCalledWith(false)
  await user.click(trigger)
  await waitFor(() => expect(details).toHaveAttribute('open'))
  expect(onOpenChange).toHaveBeenLastCalledWith(true)
})

it('takes a click on the text of a label inside a page that holds the focus itself', async () => {
  const user = userEvent.setup()
  render(<main tabIndex={-1}>
    <Disclosure label="Variety"><label>Rice<input type="checkbox" /></label></Disclosure>
  </main>)
  const trigger = screen.getByLabelText('Variety')
  await user.click(trigger)
  await user.pointer({ keys: '[MouseLeft>]', target: screen.getByText('Rice') })
  expect(screen.getByRole('main')).toHaveFocus() // where a browser puts it while the button is down
  expect(trigger.closest('details')).toHaveAttribute('open')
  await user.pointer('[/MouseLeft]')
  expect(screen.getByRole('checkbox', { name: 'Rice' })).toBeChecked()
  expect(trigger.closest('details')).toHaveAttribute('open')
})
