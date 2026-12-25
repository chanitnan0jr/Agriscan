import { useLocale } from '../../shared/i18n/locale'
import { apiCopy } from './apiCopy'
import { fieldRows, typeLabel, type ApiField } from './apiSchema'
import type { ApiCode, ApiParameter, ApiRecord } from './apiSpec'
import { GuideTable } from './GuideTable'

const hasConstraints = ({ values, defaultValue, minimum, maximum, maxItems, maxLength }: ApiField) => (
  values.length > 0 || [defaultValue, minimum, maximum, maxItems, maxLength].some((value) => value !== null)
)

function Constraints({ field }: { field: ApiField }) {
  const { locale } = useLocale()
  const t = apiCopy[locale]
  const limits = [
    [t.defaultValue, field.defaultValue], [t.minimum, field.minimum], [t.maximum, field.maximum],
    [t.maxItems, field.maxItems], [t.maxLength, field.maxLength],
  ] as const
  return (
    <>
      {field.values.length > 0 && <span className="api-constraint">{t.values}: <code>{field.values.join(', ')}</code></span>}
      {limits.map(([text, value]) => value !== null && <span key={text} className="api-constraint">{text.replace('{value}', String(value))}</span>)}
    </>
  )
}

/** The Description column is left out when no row of the table would put anything in it. */
export function FieldTable({ label, fields }: { label: string; fields: readonly ApiField[] }) {
  const { locale } = useLocale()
  const t = apiCopy[locale]
  const described = fields.some((field) => field.description[locale] || hasConstraints(field))
  return (
    <GuideTable label={label} head={[t.name, t.type, t.required, ...(described ? [t.description] : [])]}>
      {fields.map((field) => (
        <tr key={field.name}>
          <th scope="row"><code>{field.name}</code></th>
          <td><code>{field.type}</code></td>
          <td>{field.required ? t.yes : t.no}</td>
          {described && <td>{field.description[locale]}<Constraints field={field} /></td>}
        </tr>
      ))}
    </GuideTable>
  )
}

export function ParameterTable({ label, parameters, schemas }: { label: string; parameters: readonly ApiParameter[]; schemas: ApiRecord }) {
  const { locale } = useLocale()
  const t = apiCopy[locale]
  const rows = parameters.map((parameter) => ({ ...parameter, field: fieldRows(schemas, { properties: { [parameter.name]: parameter.schema } })[0] }))
  const described = rows.some(({ description, field }) => description[locale] || (field && hasConstraints(field)))
  return (
    <GuideTable label={label} head={[t.name, t.in, t.type, t.required, ...(described ? [t.description] : [])]}>
      {rows.map(({ name, place, required, description, schema, field }) => (
        <tr key={`${place}.${name}`}>
          <th scope="row"><code>{name}</code></th>
          <td>{place}</td>
          <td><code>{typeLabel(schemas, schema)}</code></td>
          <td>{required ? t.yes : t.no}</td>
          {described && <td>{description[locale]}{field && <Constraints field={field} />}</td>}
        </tr>
      ))}
    </GuideTable>
  )
}

/** Codes with their meaning. `codes` may list one that the document does not describe; it is shown without text. */
export function CodeTable({ label, codes, known }: { label: string; codes: readonly string[]; known: readonly ApiCode[] }) {
  const { locale } = useLocale()
  const t = apiCopy[locale]
  return (
    <GuideTable label={label} head={[t.code, t.meaning]}>
      {codes.map((code) => (
        <tr key={code}>
          <th scope="row"><code>{code}</code></th>
          <td>{known.find((item) => item.code === code)?.description[locale]}</td>
        </tr>
      ))}
    </GuideTable>
  )
}
