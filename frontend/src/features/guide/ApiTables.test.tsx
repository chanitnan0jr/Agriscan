import { render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import fixture from './__fixtures__/spec.json'
import { fieldRows } from './apiSchema'
import { parseSpec } from './apiSpec'
import { CodeTable, FieldTable, ParameterTable } from './ApiTables'

const spec = parseSpec(fixture)
if (!spec) throw new Error('fixture')

it('shows fields with their type, whether required, and limits', () => {
  render(<LocaleProvider><FieldTable label="Fields" fields={fieldRows(spec.schemas, { $ref: '#/components/schemas/Node' })} /></LocaleProvider>)
  const table = within(screen.getByRole('group', { name: 'Fields' }))
  const name = within(table.getByRole('row', { name: /^name/ }))
  expect(name.getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['string', 'Yes', 'Name.At most 64 characters'])
  expect(table.getByRole('row', { name: /^kind/ })).toHaveTextContent('One of: a, b')
  expect(table.getByRole('row', { name: /^parent/ })).toHaveTextContent('No')
})

it('shows parameters with place, type and allowed values', () => {
  const parameters = [...(spec.operations[0]?.parameters ?? []), { name: 'raw', place: 'query', required: false, description: { en: '', th: '' }, schema: undefined }]
  render(<LocaleProvider><ParameterTable label="Parameters" parameters={parameters} schemas={spec.schemas} /></LocaleProvider>)
  expect(screen.getByRole('row', { name: /^page/ })).toHaveTextContent('pagequerystringYesPage.One of: 1, 2At most 3 characters')
  expect(screen.getByRole('row', { name: /^dry/ })).toHaveTextContent('booleanNoDry run.')
  expect(screen.getByRole('row', { name: /^raw/ })).toHaveTextContent('rawqueryanyNo')
})

it('gives each code its meaning and lists an undocumented one without text', () => {
  render(<LocaleProvider><CodeTable label="Codes" codes={['SAMPLE_INVALID', 'UNDOCUMENTED']} known={spec.errorCodes} /></LocaleProvider>)
  expect(screen.getByRole('row', { name: /SAMPLE_INVALID/ })).toHaveTextContent('A field is invalid.')
  expect(within(screen.getByRole('row', { name: /UNDOCUMENTED/ })).getByRole('cell')).toHaveTextContent('')
})

it('shows the default, the range and what the items of a list may be', () => {
  const parameters = [
    { name: 'limit', place: 'query', required: false, description: { en: '', th: '' }, schema: { type: 'integer', default: 50, minimum: 1, maximum: 100 } },
    { name: 'group', place: 'query', required: false, description: { en: '', th: '' }, schema: { type: 'array', maxItems: 20, items: { type: 'string', enum: ['sign_in', 'user'] } } },
  ]
  render(<LocaleProvider><ParameterTable label="Parameters" parameters={parameters} schemas={{}} /></LocaleProvider>)
  expect(screen.getByRole('row', { name: /^limit/ })).toHaveTextContent('Default: 50Minimum: 1Maximum: 100')
  expect(screen.getByRole('row', { name: /^group/ })).toHaveTextContent('One of: sign_in, userAt most 20 items')
})

it('leaves out the Description column when no row has anything to put in it', () => {
  const fields = fieldRows({}, { type: 'object', properties: { id: { type: 'integer' } } })
  render(<LocaleProvider><FieldTable label="Fields" fields={fields} /></LocaleProvider>)
  expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Name', 'Type', 'Required'])
  expect(screen.getAllByRole('cell')).toHaveLength(2)
})

it('shows a default and a minimum of zero in fields and parameters', () => {
  const parameters = [
    { name: 'offset', place: 'query', required: false, description: { en: '', th: '' }, schema: { type: 'integer', default: 0, minimum: 0 } },
  ]
  const fields = fieldRows({}, { type: 'object', properties: { depth: { type: 'integer', default: 0, minimum: 0 } } })
  render(<LocaleProvider><><ParameterTable label="Parameters" parameters={parameters} schemas={{}} /><FieldTable label="Fields" fields={fields} /></></LocaleProvider>)
  expect(screen.getByRole('row', { name: /^offset/ })).toHaveTextContent('Default: 0Minimum: 0')
  expect(screen.getByRole('row', { name: /^depth/ })).toHaveTextContent('Default: 0Minimum: 0')
})
