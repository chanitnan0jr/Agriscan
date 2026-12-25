import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { expect, it, vi } from 'vitest'
import { MultiChoice } from './MultiChoice'

type Props = Parameters<typeof MultiChoice>[0]
const texts = { name: 'region', label: 'Region', triggerLabel: 'Filter by Region', allLabel: 'All', limitNote: 'Twenty at most.', searchLabel: 'Search', noMatch: 'Nothing matches.' }
const many = Array.from({ length: 21 }, (_, index) => `R${index + 1}`)

const none: readonly string[] = []
const two = ['North', 'South']

function Stateful({ initial = none, options = two, placeholder }: { initial?: readonly string[]; options?: readonly string[]; placeholder?: string }) {
  const [value, setValue] = useState(initial)
  return <MultiChoice {...texts} {...(placeholder ? { placeholder } : {})} value={value} options={options} onChange={setValue} />
}
const trigger = () => screen.getByLabelText('Filter by Region')
const box = (name: string) => within(screen.getByRole('group', { name: 'Region', hidden: true })).getByRole('checkbox', { name, hidden: true })

it('shows the field name, then one value, then a count, and stays open while ticking', async () => {
  const user = userEvent.setup()
  render(<Stateful />)
  expect(trigger()).toHaveTextContent(/^Region$/)
  await user.click(trigger())
  expect(box('All')).toBeChecked()
  await user.click(box('South'))
  expect(trigger()).toHaveTextContent(/^South$/)
  expect(box('All')).not.toBeChecked()
  await user.click(box('North'))
  expect(trigger()).toHaveTextContent(/^Region2$/)
  expect(box('North')).toBeChecked()
  expect(box('South')).toBeChecked()
  expect(trigger().closest('details')).toHaveAttribute('open')
  await user.click(box('South'))
  expect(trigger()).toHaveTextContent(/^North$/)
  expect(box('South')).not.toBeChecked()
  await user.click(box('All'))
  expect(trigger()).toHaveTextContent(/^Region$/)
  expect(box('North')).not.toBeChecked()
})

it('uses the placeholder while empty and keeps a value that is not in the options until it is unticked', async () => {
  const user = userEvent.setup()
  render(<Stateful initial={['Old']} placeholder="All regions" />)
  expect(trigger()).toHaveTextContent(/^Old$/)
  expect(box('Old')).toBeChecked()
  await user.click(box('Old'))
  expect(trigger()).toHaveTextContent(/^All regions$/)
  expect(screen.queryByRole('checkbox', { name: 'Old', hidden: true })).not.toBeInTheDocument()
})

it('passes an update that applies to the latest value of the owner', async () => {
  const user = userEvent.setup()
  const change = vi.fn<Props['onChange']>()
  render(<MultiChoice {...texts} value={['North']} options={['North', 'South', 'West']} onChange={change} />)
  await user.click(box('South'))
  await user.click(box('North'))
  await user.click(box('All'))
  const [add, drop, clear] = change.mock.calls.map(([update]) => update(['North', 'West']))
  expect(add).toEqual(['North', 'West', 'South'])
  expect(drop).toEqual(['West'])
  expect(clear).toEqual([])
})

it('blocks further ticks and says why once twenty are chosen', async () => {
  const user = userEvent.setup()
  render(<Stateful initial={many.slice(0, 19)} options={many} />)
  expect(box('R21')).toBeEnabled()
  expect(screen.queryByText('Twenty at most.')).not.toBeInTheDocument()
  await user.click(box('R20'))
  expect(box('R21')).toBeDisabled()
  expect(box('R20')).toBeEnabled()
  expect(box('All')).toBeEnabled()
  expect(screen.getByRole('status', { hidden: true })).toHaveTextContent('Twenty at most.')
  await user.click(box('R21'))
  expect(box('R21')).not.toBeChecked()
  await user.click(box('R1'))
  expect(box('R21')).toBeEnabled()
  expect(screen.queryByText('Twenty at most.')).not.toBeInTheDocument()
})

it('offers a search from eleven choices on, which hides choices but keeps what is ticked', async () => {
  const user = userEvent.setup()
  const names = ['Bangkok', 'Chiang Mai', 'Chiang Rai', ...many.slice(0, 8)]
  const { rerender } = render(<Stateful options={none} />)
  expect(screen.queryByText('Nothing matches.')).not.toBeInTheDocument()
  rerender(<Stateful options={names.slice(0, 10)} />)
  expect(screen.queryByRole('searchbox', { hidden: true })).not.toBeInTheDocument()
  rerender(<Stateful options={names} />)
  await user.click(trigger())
  await user.click(box('Bangkok'))
  const search = screen.getByRole('searchbox', { name: 'Search' })
  await user.type(search, ' CHIANG ')
  expect(screen.getAllByRole('checkbox', { hidden: true }).map((item) => item.closest('label')?.textContent)).toEqual(['All', 'Chiang Mai', 'Chiang Rai'])
  await user.click(box('Chiang Rai'))
  expect(trigger()).toHaveTextContent(/^Region2$/)
  await user.type(search, 'x')
  expect(screen.getByRole('status')).toHaveTextContent('Nothing matches.')
  await user.clear(search)
  expect(screen.queryByText('Nothing matches.')).not.toBeInTheDocument()
  expect(box('Bangkok')).toBeChecked()
})

it('is a disabled button without choices while disabled', () => {
  render(<MultiChoice {...texts} disabled triggerClassName="ws-field" value={['North']} options={[]} onChange={vi.fn()} />)
  expect(screen.getByRole('button', { name: 'Filter by Region' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Filter by Region' })).toHaveTextContent('North')
  expect(screen.queryByRole('checkbox', { hidden: true })).not.toBeInTheDocument()
})
