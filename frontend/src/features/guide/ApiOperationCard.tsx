import { useState } from 'react'
import { Link } from 'react-router'
import { useLocale } from '../../shared/i18n/locale'
import { apiCopy } from './apiCopy'
import { ApiExample } from './ApiExample'
import { fieldRows, typeLabel } from './apiSchema'
import type { ApiContent, ApiOperation, ApiResponse, ApiSpec } from './apiSpec'
import { CodeTable, FieldTable, ParameterTable } from './ApiTables'

function accessText(operation: ApiOperation, t: (typeof apiCopy)['en' | 'th']) {
  const texts: Readonly<Record<string, string>> = { public: t.public, refresh_cookie: t.refresh, signed_in: t.signedIn, permission: t.permission }
  const text = texts[operation.access] ?? operation.access
  if (operation.actions.length === 0) return text
  if (operation.actions.length === 1 && operation.access === 'permission') return `${t.permissionOne} ${operation.actions.join()}`
  return `${text}: ${operation.actions.join(', ')}`
}

/** One body in one content type: its fields and, when given, an example. */
function Content({ spec, content, label }: { spec: ApiSpec; content: ApiContent; label: string }) {
  const rows = fieldRows(spec.schemas, content.schema)
  return (
    <>
      <p className="ws-section-note"><code>{content.type}</code>{content.schema !== undefined && <> · <code>{typeLabel(spec.schemas, content.schema)}</code></>}</p>
      {rows.length > 0 && <FieldTable label={label} fields={rows} />}
      {content.example !== undefined && <ApiExample value={content.example} label={label} />}
    </>
  )
}

function Response({ spec, operation, response }: { spec: ApiSpec; operation: ApiOperation; response: ApiResponse }) {
  const { locale } = useLocale()
  const t = apiCopy[locale]
  const label = `${operation.method} ${operation.path} ${response.status}`
  const failed = Number(response.status) >= 400
  return (
    <div className="api-response">
      <h5><code>{response.status}</code> {response.description[locale]}</h5>
      {!failed && response.content.map((content) => <Content key={content.type} spec={spec} content={content} label={`${label} ${t.fields}`} />)}
      {response.errorCodes.length > 0 && <CodeTable label={`${label} ${t.errorCodes}`} codes={response.errorCodes} known={spec.errorCodes} />}
    </div>
  )
}

function Details({ spec, operation }: { spec: ApiSpec; operation: ApiOperation }) {
  const { locale } = useLocale()
  const t = apiCopy[locale]
  const limit = operation.rateLimit
  const name = `${operation.method} ${operation.path}`
  const request = `${name} ${t.request}`
  return (
    <div className="api-details">
      <p>{operation.description[locale]}</p>
      <dl className="api-facts">
        <dt>{t.access}</dt>
        <dd>{accessText(operation, t)}</dd>
        <dt>{t.rate}</dt>
        <dd>{limit ? t.rateValue.replace('{rps}', String(limit.perSecond)).replace('{burst}', String(limit.burst)).replace('{bucket}', limit.bucket) : t.noRate}</dd>
      </dl>
      <p><Link to={{ hash: operation.id }} className="guide-link">{t.link}</Link></p>
      {operation.parameters.length > 0 && (
        <>
          <h4>{t.parameters}</h4>
          <ParameterTable label={`${name} ${t.parameters}`} parameters={operation.parameters} schemas={spec.schemas} />
        </>
      )}
      {operation.body && (
        <>
          <h4>{t.request}</h4>
          <p>{operation.body.description[locale]}</p>
          {operation.body.content.map((content) => <Content key={content.type} spec={spec} content={content} label={request} />)}
        </>
      )}
      <h4>{t.responses}</h4>
      {operation.responses.map((response) => <Response key={response.status} spec={spec} operation={operation} response={response} />)}
    </div>
  )
}

/** Closed by default; the tables are only built once it is opened. */
export function ApiOperationCard({ spec, operation }: { spec: ApiSpec; operation: ApiOperation }) {
  const { locale } = useLocale()
  const [open, setOpen] = useState(false)
  return (
    <details id={operation.id} className="ws-surface api-operation" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <span className="api-marker" aria-hidden="true" />
        <h3 className="api-title">
          <span className="api-method">{operation.method}</span>{' '}
          <code className="api-path">{operation.path}</code>{' '}
          <span className="api-summary">{operation.summary[locale]}</span>
        </h3>
      </summary>
      {open && <Details spec={spec} operation={operation} />}
    </details>
  )
}
