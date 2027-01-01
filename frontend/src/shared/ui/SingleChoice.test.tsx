import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { expect, it, vi } from 'vitest'
import { SingleChoice } from './SingleChoice'

type Props = Parameters<typeof SingleChoice>[0]
const texts = { name: 'food', label: 'Food or feed', triggerLabel: 'Food or feed', allLabel: 'All' }
const options = ['food', 'feed']
const labels = { food: 'Food', feed: 'Animal feed' }

function Stateful({ initial = '', onChange, ...props }: Partial<Props> & { initial?: string }) {
  const [value, setValue] = useState(initial)
  return <SingleChoice {...texts} options={options} {...props} value={value} onChange={(next) => { onChange?.(next); setValue(next) }} />
}
const trigger = (name: string) => screen.getByLabelText(name)
const radio = (name: string) => within(screen.getByRole('group', { name: 'Food or feed', hidden: true })).getByRole('radio', { name, hidden: true })
const optionTexts = () => screen.getAllByRole('radio', { hidden: true }).map((input) => input.parentElement?.textContent)

it('shows the field name, then the words of the choice, and closes on a pointer pick of the text or the input', async () => {
  const user = userEvent.setup()
  const onChange = vi.fn()
  render(<Stateful labels={labels} triggerClassName="pill" onChange={onChange} />)
  const summary = trigger('Food or feed')
  expect(summary).toHaveTextContent(/^Food or feed$/)
  expect(summary).toHaveClass('ws-control', 'pill')
  expect(optionTexts()).toEqual(['All', 'Food', 'Animal feed'])
  expect(radio('All')).toBeChecked()

  await user.click(summary)
  await user.click(screen.getByText('Food', { selector: 'label' }))
  expect(onChange).toHaveBeenCalledExactlyOnceWith('food')
  expect(summary).toHaveTextContent(/^Food$/)
  // "Food" is also a part of the field's name: the choice must still be said.
  expect(summary).toHaveAccessibleName('Food or feed: Food')
  expect(summary.closest('details')).not.toHaveAttribute('open')
  expect(summary).toHaveFocus()

  await user.click(summary)
  await user.click(radio('All'))
  expect(onChange).toHaveBeenLastCalledWith('')
  expect(summary).toHaveAccessibleName('Food or feed')
  expect(summary.closest('details')).not.toHaveAttribute('open')
})

it('shows raw values without words for them, and the placeholder while nothing is chosen', async () => {
  const user = userEvent.setup()
  render(<Stateful placeholder="All food / feed" />)
  const summary = trigger('Food or feed: All food / feed')
  expect(summary).toHaveTextContent(/^All food \/ feed$/)
  await user.click(radio('feed'))
  expect(summary).toHaveAccessibleName('Food or feed: feed')
  expect(summary).toHaveTextContent(/^feed$/)
})

it('offers a value that is not in the options until another one is chosen', async () => {
  const user = userEvent.setup()
  render(<Stateful initial="legacy" labels={labels} />)
  expect(trigger('Food or feed: legacy')).toBeVisible()
  expect(optionTexts()).toEqual(['All', 'legacy', 'Food', 'Animal feed'])
  expect(radio('legacy')).toBeChecked()
  await user.click(radio('Food'))
  expect(optionTexts()).toEqual(['All', 'Food', 'Animal feed'])
})

it('applies arrow keys with the list open, even after a press that was not finished, and closes on Enter or Escape', async () => {
  const user = userEvent.setup()
  const onChange = vi.fn()
  render(<Stateful labels={labels} onChange={onChange} />)
  const summary = trigger('Food or feed')
  const details = summary.closest('details')
  await user.click(summary)
  fireEvent.pointerDown(radio('Food'))
  act(() => radio('All').focus())
  await user.keyboard('{ArrowDown}')
  expect(onChange).toHaveBeenCalledExactlyOnceWith('food')
  expect(details).toHaveAttribute('open')
  expect(radio('Food')).toHaveFocus()
  expect(fireEvent.keyDown(radio('Food'), { key: 'Enter' })).toBe(false)
  expect(details).not.toHaveAttribute('open')
  expect(summary).toHaveFocus()

  await user.click(summary)
  act(() => radio('Food').focus())
  await user.keyboard('{Escape}')
  expect(details).not.toHaveAttribute('open')
  expect(summary).toHaveFocus()
  expect(onChange).toHaveBeenCalledOnce()
})

it('stays open for a click without a pointer, also after a pick with one', async () => {
  const user = userEvent.setup()
  render(<Stateful labels={labels} />)
  const summary = trigger('Food or feed')
  await user.click(summary)
  await user.click(radio('Food'))
  await user.click(summary)
  fireEvent.click(radio('Animal feed'))
  expect(radio('Animal feed')).toBeChecked()
  expect(summary.closest('details')).toHaveAttribute('open')
})
