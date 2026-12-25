import { expect, it } from 'vitest'
import fixture from './__fixtures__/spec.json'
import { fieldRows, typeLabel } from './apiSchema'

const schemas = fixture.components.schemas

it('lists the fields of a schema that refers to itself once', () => {
  const rows = fieldRows(schemas, { $ref: '#/components/schemas/Node' })
  expect(rows.map(({ name, type, required }) => [name, type, required])).toEqual([
    ['name', 'string', true],
    ['parent', 'Node | null', false],
    ['children', 'Node[]', false],
    ['kind', 'string | null', false],
  ])
  expect(rows[0]).toMatchObject({ maxLength: 64, description: { en: 'Name.', th: 'ชื่อ' }, values: [] })
  expect(rows[3]?.values).toEqual(['a', 'b'])
})

it('walks nested objects, arrays and maps with their paths', () => {
  const rows = fieldRows({ Leaf: { type: 'object', description: 'A leaf.', properties: { id: { type: 'integer' } } } }, {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        one: { $ref: '#/components/schemas/Leaf' },
        many: { type: 'object', additionalProperties: { type: 'array', items: { $ref: '#/components/schemas/Leaf' } } },
        flags: { type: 'object', additionalProperties: true },
      },
    },
  })
  expect(rows.map(({ name, type }) => [name, type])).toEqual([
    ['[].one', 'Leaf'],
    ['[].one.id', 'integer'],
    ['[].many', 'map of Leaf[]'],
    ['[].many.*[].id', 'integer'],
    ['[].flags', 'object'],
  ])
  expect(rows[0]?.description).toEqual({ en: 'A leaf.', th: 'A leaf.' })
})

it('names plain, formatted, unknown and foreign types', () => {
  expect(typeLabel({}, { type: 'string', format: 'date' })).toBe('string (date)')
  expect(typeLabel({}, { type: ['string', 'number', 'null'] })).toBe('string | number | null')
  expect(typeLabel({}, { oneOf: [{ type: 'string' }] })).toBe('string')
  expect(typeLabel({}, { $ref: '#/components/schemas/Gone' })).toBe('Gone')
  expect(typeLabel({}, undefined)).toBe('any')
  expect(fieldRows({}, { type: 'string' })).toEqual([])
})

it('stops at a depth no real answer reaches', () => {
  let nested: unknown = { type: 'string' }
  let list: unknown = { type: 'string' }
  let map: unknown = { type: 'string' }
  for (let i = 0; i < 20; i++) {
    nested = { type: 'object', properties: { x: nested } }
    list = { type: 'array', items: list }
    map = { type: 'object', additionalProperties: map }
  }
  expect(fieldRows({}, nested).length).toBeLessThan(10)
  expect(typeLabel({}, list).split('[]').length).toBeLessThan(11)
  expect(typeLabel({}, map).split('map of').length).toBeLessThan(11)
})
