import { Suspense, useState, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Outlet } from 'react-router'
import { appCopy, useLocale } from '../../shared/i18n/locale'
import { useAuth } from '../auth/auth'

export const VIEW_SAMPLES_ACTION = 'sample:view_list_detail'

export type SamplesOutletContext = {
  readonly token: string
  readonly scope: 'own_samples' | 'lab_all_samples'
  readonly signInAgain: () => void
}

function findSampleScope(
  permissions: readonly { readonly action: string; readonly data_scope: string }[],
): 'own_samples' | 'lab_all_samples' | null {
  const granted = permissions.find((permission) => permission.action === VIEW_SAMPLES_ACTION)
  if (!granted) return null
  const scope = granted.data_scope
  return scope === 'own_samples' || scope === 'lab_all_samples' ? scope : null
}

function BoundaryMessage({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <section className="mx-auto max-w-6xl px-4 pt-32 pb-20">
      <div className="space-y-4 rounded-2xl border border-brand/15 bg-surface p-6 shadow-card">
        <h1 className="text-2xl font-bold text-editorial">{title}</h1>
        {action}
      </div>
    </section>
  )
}

function LoadingStatus() {
  const { locale } = useLocale()
  return <output className="block px-4 pt-32 pb-20">{appCopy[locale].loading}</output>
}

function SamplesSession(context: SamplesOutletContext) {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000, refetchOnWindowFocus: false } } }),
  )
  return (
    <QueryClientProvider client={client}>
      <Suspense fallback={<LoadingStatus />}>
        <Outlet context={context} />
      </Suspense>
    </QueryClientProvider>
  )
}

export function SamplesBoundary({ onOpenSignIn }: { onOpenSignIn: () => void }) {
  const { locale } = useLocale()
  const { session, initializing, forgetSession } = useAuth()
  const t = appCopy[locale]

  if (initializing) return <LoadingStatus />
  if (!session) {
    return (
      <BoundaryMessage
        title={t.signInRequired}
        action={<button type="button" className="cursor-pointer font-semibold text-brand underline" onClick={onOpenSignIn}>{t.signIn}</button>}
      />
    )
  }

  const scope = findSampleScope(session.permissions)
  if (!scope) return <BoundaryMessage title={t.accessDenied} />

  function signInAgain() {
    forgetSession()
    onOpenSignIn()
  }

  return <SamplesSession key={session.user.id} token={session.accessToken} scope={scope} signInAgain={signInAgain} />
}

