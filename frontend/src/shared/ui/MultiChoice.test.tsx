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
const trigger = (name: string) => screen.getByLabelText(name)
const box = (name: string) => within(screen.getByRole('group', { name: 'Region', hidden: true })).getByRole('checkbox', { name, hidden: true })

it('shows the field name, then one value, then a count, and stays open while ticking', async () => {
  const user = userEvent.setup()
  render(<Stateful />)
  expect(trigger('Filter by Region')).toHaveTextContent(/^Region$/)
  await user.click(trigger('Filter by Region'))
  expect(box('All')).toBeChecked()
  await user.click(box('South'))
  expect(trigger('Filter by Region: South')).toHaveTextContent(/^South$/)
  expect(trigger('Filter by Region: South')).toHaveAccessibleName('Filter by Region: South')
  expect(box('All')).not.toBeChecked()
  await user.click(box('North'))
  expect(trigger('Filter by Region 2: South, North')).toHaveTextContent(/^Region 2$/)
  expect(trigger('Filter by Region 2: South, North')).toHaveAccessibleName('Filter by Region 2: South, North')
  expect(box('North')).toBeChecked()
  expect(box('South')).toBeChecked()
  expect(trigger('Filter by Region 2: South, North').closest('details')).toHaveAttribute('open')
  await user.click(box('South'))
  expect(trigger('Filter by Region: North')).toHaveTextContent(/^North$/)
  expect(box('South')).not.toBeChecked()
  await user.click(box('All'))
  expect(trigger('Filter by Region')).toHaveTextContent(/^Region$/)
  expect(box('North')).not.toBeChecked()
})

it('uses the placeholder while empty and keeps a value that is not in the options until it is unticked', async () => {
  const user = userEvent.setup()
  render(<Stateful initial={['Old']} placeholder="All regions" />)
  expect(trigger('Filter by Region: Old')).toHaveTextContent(/^Old$/)
  expect(box('Old')).toBeChecked()
  await user.click(box('Old'))
  expect(trigger('Filter by Region: All regions')).toHaveTextContent(/^All regions$/)
  expect(trigger('Filter by Region: All regions')).toHaveAccessibleName('Filter by Region: All regions')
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
  await user.click(trigger('Filter by Region'))
  await user.click(box('Bangkok'))
  const search = screen.getByRole('searchbox', { name: 'Search' })
  await user.type(search, ' CHIANG ')
  expect(screen.getAllByRole('checkbox', { hidden: true }).map((item) => item.closest('label')?.textContent)).toEqual(['All', 'Chiang Mai', 'Chiang Rai'])
  await user.click(box('Chiang Rai'))
  expect(trigger('Filter by Region 2: Bangkok, Chiang Rai')).toHaveTextContent(/^Region 2$/)
  await user.type(search, 'x')
  expect(screen.getByRole('status')).toHaveTextContent('Nothing matches.')
  await user.clear(search)
  expect(screen.queryByText('Nothing matches.')).not.toBeInTheDocument()
  expect(box('Bangkok')).toBeChecked()
})

it('is a disabled button without choices while disabled', () => {
  render(<MultiChoice {...texts} disabled triggerClassName="ws-field" value={['North']} options={[]} onChange={vi.fn()} />)
  expect(screen.getByRole('button', { name: 'Filter by Region: North' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Filter by Region: North' })).toHaveTextContent('North')
  expect(screen.queryByRole('checkbox', { hidden: true })).not.toBeInTheDocument()
})

it('names a trigger whose triggerLabel is the field from its shown text, including count, and gives the disabled button the same name', () => {
  const props = { ...texts, triggerLabel: 'Region', placeholder: 'All regions' }
  const empty = render(<MultiChoice {...props} value={[]} options={['A', 'B', 'C']} onChange={vi.fn()} />)
  expect(screen.getByLabelText('Region: All regions')).toHaveAccessibleName('Region: All regions')
  empty.rerender(<MultiChoice {...props} disabled value={[]} options={['A', 'B', 'C']} onChange={vi.fn()} />)
  expect(screen.getByRole('button', { name: 'Region: All regions' })).toBeDisabled()
  empty.rerender(<MultiChoice {...props} value={['A', 'B', 'C']} options={['A', 'B', 'C']} onChange={vi.fn()} />)
  expect(screen.getByLabelText('Region 3: A, B, C')).toHaveAccessibleName('Region 3: A, B, C')
  expect(screen.getByLabelText('Region 3: A, B, C')).toHaveTextContent(/^Region 3$/)
  empty.rerender(<MultiChoice {...props} disabled value={['A', 'B', 'C']} options={['A', 'B', 'C']} onChange={vi.fn()} />)
  expect(screen.getByRole('button', { name: 'Region 3: A, B, C' })).toBeDisabled()
})

it('shows labels for its values in the trigger, accessible name and list while keeping raw values', async () => {
  const user = userEvent.setup()
  const labels = { field: 'แปลงเพาะปลูก', market: 'ตลาด', storage: 'คลังเก็บ', export: 'ส่งออก' }
  const options = ['field', 'market', 'storage', 'export']
  const onChange = vi.fn<Props['onChange']>()
  const view = render(<MultiChoice {...texts} placeholder="All types" value={[]} options={options} labels={labels} onChange={onChange} />)
  expect(trigger('Filter by Region: All types')).toHaveTextContent(/^All types$/)

  view.rerender(<MultiChoice {...texts} placeholder="All types" value={['field']} options={options} labels={labels} onChange={onChange} />)
  expect(trigger('Filter by Region: แปลงเพาะปลูก')).toHaveTextContent(/^แปลงเพาะปลูก$/)
  expect(box('แปลงเพาะปลูก')).toBeChecked()
  expect(box('แปลงเพาะปลูก')).toHaveAttribute('value', 'field')
  expect(screen.queryByRole('checkbox', { name: 'field', hidden: true })).not.toBeInTheDocument()
  await user.click(box('ตลาด'))
  expect(onChange).toHaveBeenCalledOnce()
  expect(onChange.mock.calls[0]?.[0](['field'])).toEqual(['field', 'market'])

  view.rerender(<MultiChoice {...texts} placeholder="All types" value={['field', 'market']} options={options} labels={labels} onChange={onChange} />)
  expect(trigger('Filter by Region 2: แปลงเพาะปลูก, ตลาด')).toHaveAccessibleName('Filter by Region 2: แปลงเพาะปลูก, ตลาด')
  expect(trigger('Filter by Region 2: แปลงเพาะปลูก, ตลาด')).toHaveTextContent(/^Region 2$/)
  expect(box('ตลาด')).toHaveAttribute('value', 'market')

  view.rerender(<MultiChoice {...texts} placeholder="All types" disabled value={['market']} options={options} labels={labels} onChange={onChange} />)
  expect(screen.getByRole('button', { name: 'Filter by Region: ตลาด' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Filter by Region: ตลาด' })).toHaveTextContent('ตลาด')
})

it('falls back to the raw value for a value without a label and searches by label', async () => {
  const user = userEvent.setup()
  const labels = Object.fromEntries(many.map((code) => [code, `คำอธิบาย ${code}`]))
  labels['R1'] = 'ตลาดสด'
  labels['R2'] = 'Fresh Market'
  const view = render(<MultiChoice {...texts} value={['Unknown']} options={many} labels={labels} onChange={vi.fn()} />)
  expect(trigger('Filter by Region: Unknown')).toHaveTextContent('Unknown')
  expect(box('Unknown')).toBeChecked()
  await user.click(trigger('Filter by Region: Unknown'))
  const search = screen.getByRole('searchbox', { name: 'Search' })
  await user.type(search, 'fresh MARKET')
  expect(box('Fresh Market')).toHaveAttribute('value', 'R2')
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.queryByRole('checkbox', { name: 'R2', hidden: true })).not.toBeInTheDocument()
  await user.clear(search)
  await user.type(search, 'ตลาดสด')
  expect(screen.getAllByRole('checkbox', { hidden: true }).map((input) => input.getAttribute('value'))).toEqual([null, 'R1'])
  expect(box('ตลาดสด')).toHaveAttribute('value', 'R1')
  await user.clear(search)
  await user.type(search, 'คำอธิบาย R3')
  expect(box('คำอธิบาย R3')).toHaveAttribute('value', 'R3')
  expect(screen.queryByRole('checkbox', { name: 'R3', hidden: true })).not.toBeInTheDocument()
  await user.clear(search)
  await user.type(search, 'no match at all')
  expect(screen.getByRole('status')).toHaveTextContent('Nothing matches.')
  view.unmount()
})
