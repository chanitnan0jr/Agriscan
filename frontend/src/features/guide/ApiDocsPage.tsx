import { useState } from 'react'
import { QueryClientProvider, useQuery } from '@tanstack/react-query'
import { Link, useLocation } from 'react-router'
import { createQueryClient } from '../../shared/api/queryClient'
import { useLocale } from '../../shared/i18n/locale'
import { PageHeading } from '../../shared/ui/PageHeading'
import { RequestAlert } from '../../shared/ui/RequestAlert'
import { AuthGate } from '../auth/AuthGate'
import { useAuth, type AuthSession } from '../auth/auth'
import { apiCopy } from './apiCopy'
import { ApiOperationCard } from './ApiOperationCard'
import { fieldRows } from './apiSchema'
import { getApiSpec, type ApiCode, type ApiOperation, type ApiSpec } from './apiSpec'
import { CodeTable, FieldTable } from './ApiTables'
import { useHashTarget } from './useHashTarget'
import './Guide.css'

/** Every word of the filter, in any order, in the method, path or summary in either language. */
function matches(operation: ApiOperation, filter: string): boolean {
  const text = `${operation.method} ${operation.path} ${operation.summary.en} ${operation.summary.th}`.toLowerCase()
  return filter.toLowerCase().split(/\s+/).every((word) => text.includes(word))
}

/**
 * The filter text, and the endpoints it leaves. The endpoint the address names is never filtered out, and going to it
 * empties the filter.
 */
function useFilter(operations: readonly ApiOperation[]) {
  const { hash, key } = useLocation()
  const at = `${key}${hash}`
  const named = hash.slice(1)
  const [typed, setTyped] = useState({ text: '', at })
  if (typed.at !== at && operations.some(({ id }) => id === named)) setTyped({ text: '', at })
  const filter = typed.text
  const shown = operations.filter((operation) => operation.id === named || matches(operation, filter))
  return { filter, shown, setFilter: (text: string) => setTyped({ text, at }) }
}

/** The shape of an error answer and the codes that are not tied to one endpoint. */
function Reference({ spec }: { spec: ApiSpec }) {
  const { locale } = useLocale()
  const t = apiCopy[locale]
  const tables: readonly (readonly [string, readonly ApiCode[]])[] = [[t.fieldCodes, spec.fieldErrorCodes], [t.rowCodes, spec.rowErrorCodes]]
  const problem = fieldRows(spec.schemas, { $ref: '#/components/schemas/Problem' })
  return (
    <>
      {problem.length > 0 && (
        <section className="ws-surface ws-surface-body guide-section">
          <h2 className="ws-section-title">{t.errorShape}</h2>
          <p>{t.errorIntro}</p>
          <FieldTable label={t.errorShape} fields={problem} />
        </section>
      )}
      {tables.map(([title, codes]) => codes.length > 0 && (
        <section key={title} className="ws-surface ws-surface-body guide-section">
          <h2 className="ws-section-title">{title}</h2>
          <CodeTable label={title} codes={codes.map(({ code }) => code)} known={codes} />
        </section>
      ))}
    </>
  )
}

function Operations({ spec }: { spec: ApiSpec }) {
  const { locale } = useLocale()
  const t = apiCopy[locale]
  const { filter, shown, setFilter } = useFilter(spec.operations)
  const groups = spec.tags.map((tag) => ({ tag, operations: shown.filter((operation) => operation.tag === tag.name) })).filter((group) => group.operations.length > 0)
  useHashTarget()
  return (
    <div className="ws-stack">
      <label className="api-filter">
        {t.filter}
        <input type="search" className="ws-field" value={filter} placeholder={t.filterPlaceholder} onChange={(event) => setFilter(event.currentTarget.value)} />
      </label>
      {groups.length === 0 && <output className="ws-state ws-state-title">{t.noMatches}</output>}
      {groups.length > 0 && (
        <nav aria-label={t.groups} className="api-tags">
          {groups.map(({ tag }) => <Link key={tag.name} to={{ hash: `tag-${tag.name}` }} className="guide-link">{tag.title[locale]}</Link>)}
        </nav>
      )}
      {groups.map(({ tag, operations }) => (
        <section key={tag.name} className="api-group" aria-labelledby={`tag-${tag.name}`}>
          <h2 id={`tag-${tag.name}`} tabIndex={-1} className="guide-heading ws-heading">{tag.title[locale]}</h2>
          <p className="ws-section-note">{tag.description[locale]}</p>
          {operations.map((operation) => <ApiOperationCard key={operation.id} spec={spec} operation={operation} />)}
        </section>
      ))}
      {groups.length > 0 && <Reference spec={spec} />}
    </div>
  )
}

function SpecLoader({ token, onSignIn }: { token: string; onSignIn: () => void }) {
  const { locale } = useLocale()
  const t = apiCopy[locale]
  const spec = useQuery({ queryKey: ['api-spec'], queryFn: ({ signal }) => getApiSpec(token, signal) })
  if (spec.isError) return <RequestAlert error={spec.error} onRetry={() => void spec.refetch()} onSignIn={onSignIn} />
  if (spec.isPending) return <div className="ws-state ws-state-inline"><output className="text-sm font-semibold text-muted">{t.loading}</output></div>
  return <Operations spec={spec.data} />
}

function ApiSession({ session, onSignIn }: { session: AuthSession; onSignIn: () => void }) {
  const { locale } = useLocale()
  const t = apiCopy[locale]
  const [client] = useState(() => createQueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000, refetchOnWindowFocus: false } } }))
  return (
    <QueryClientProvider client={client}>
      <section className="ws-page">
        <PageHeading title={t.title} description={t.subtitle} actions={<Link to="/guide" className="ws-control">{t.back}</Link>} />
        <SpecLoader token={session.accessToken} onSignIn={onSignIn} />
      </section>
    </QueryClientProvider>
  )
}

/** /guide/api: a read-only view of the API description, for signed-in users. */
export default function ApiDocsPage({ onOpenSignIn }: { onOpenSignIn: () => void }) {
  const { locale } = useLocale()
  const { forgetSession } = useAuth()
  function signInAgain() {
    forgetSession()
    onOpenSignIn()
  }
  return (
    <AuthGate onOpenSignIn={onOpenSignIn} signInTitle={apiCopy[locale].signIn}>
      {(session) => <ApiSession key={session.user.id} session={session} onSignIn={signInAgain} />}
    </AuthGate>
  )
}
