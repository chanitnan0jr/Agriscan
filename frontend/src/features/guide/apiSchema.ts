import { record, refName, twin, type ApiRecord, type ApiText } from './apiSpec'

/** One row of a fields table. */
export type ApiField = {
  readonly name: string
  readonly type: string
  readonly required: boolean
  readonly description: ApiText
  readonly values: readonly string[]
  readonly defaultValue: string | null
  readonly minimum: number | null
  readonly maximum: number | null
  readonly maxItems: number | null
  readonly maxLength: number | null
}

/** Deeper than any real answer; stops a schema that nests itself without a $ref name from repeating. */
const maxDepth = 8

/** A schema with its $ref followed. `chain` holds the names already open, so a schema that contains itself stops. */
function open(schemas: ApiRecord, value: unknown, chain: readonly string[]) {
  let schema = record(value)
  let names = chain
  let nullable = false
  const variants = [schema['anyOf'], schema['oneOf']].find(Array.isArray)
  if (variants) {
    const real = variants.filter((item) => record(item)['type'] !== 'null')
    nullable = real.length < variants.length
    schema = record(real[0])
  }
  const name = refName(schema, 'schemas')
  if (name) {
    const seen = names.includes(name)
    schema = seen ? {} : record(schemas[name])
    names = [...names, name]
  }
  return { schema, names, name, nullable }
}

function typeNames(schema: ApiRecord): string[] {
  const type = schema['type']
  const types = Array.isArray(type) ? type : [type]
  return types.filter((item) => typeof item === 'string')
}

/** "string | null", "User[]", "map of integer" or a component name. */
export function typeLabel(schemas: ApiRecord, value: unknown, depth = 0): string {
  const { schema, name, nullable } = open(schemas, value, [])
  const types = typeNames(schema)
  let label = name || types.filter((type) => type !== 'null').join(' | ') || 'any'
  if (!name && types.includes('array') && depth < maxDepth) label = `${typeLabel(schemas, schema['items'], depth + 1)}[]`
  const extra = schema['additionalProperties']
  if (!name && typeof extra === 'object' && extra !== null && depth < maxDepth) label = `map of ${typeLabel(schemas, extra, depth + 1)}`
  if (schema['format'] !== undefined) label = `${label} (${String(schema['format'])})`
  return nullable || types.includes('null') ? `${label} | null` : label
}

const limit = (value: unknown) => (typeof value === 'number' ? value : null)

/** The allowed values of a schema, or of each item when it is an array. */
function enumValues(schema: ApiRecord, schemas: ApiRecord): string[] {
  const own = schema['items'] === undefined ? schema : open(schemas, schema['items'], []).schema
  return Array.isArray(own['enum']) ? own['enum'].filter((item) => item !== null).map(String) : []
}

function row(name: string, value: unknown, schema: ApiRecord, required: boolean, schemas: ApiRecord): ApiField {
  const own = twin(record(value), 'description')
  const fallback = record(value)['default'] ?? schema['default']
  return {
    name,
    type: typeLabel(schemas, value),
    required,
    description: own.en ? own : twin(schema, 'description'),
    values: enumValues(schema, schemas),
    defaultValue: fallback === undefined ? null : String(fallback),
    minimum: limit(schema['minimum']),
    maximum: limit(schema['maximum']),
    maxItems: limit(schema['maxItems']),
    maxLength: limit(schema['maxLength']),
  }
}

/** The members of an object, an array's items or a map's values, each with its path. */
function members(schemas: ApiRecord, value: unknown, path: string, chain: readonly string[]): ApiField[] {
  if (chain.length + path.split('.').length > maxDepth) return []
  const { schema, names } = open(schemas, value, chain)
  if (schema['items'] !== undefined) return members(schemas, schema['items'], `${path}[]`, names)
  const prefix = path ? `${path}.` : ''
  const required = Array.isArray(schema['required']) ? schema['required'] : []
  const rows: ApiField[] = []
  for (const [key, child] of Object.entries(record(schema['properties']))) {
    rows.push(row(prefix + key, child, open(schemas, child, names).schema, required.includes(key), schemas), ...members(schemas, child, prefix + key, names))
  }
  const extra = schema['additionalProperties']
  if (typeof extra === 'object' && extra !== null) rows.push(...members(schemas, extra, `${prefix}*`, names))
  return rows
}

/** Every field of a request or response schema; empty for a plain value such as a CSV file. */
export function fieldRows(schemas: ApiRecord, schema: unknown): ApiField[] {
  return members(schemas, schema, '', [])
}
