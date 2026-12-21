import { Suspense, useState, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Outlet } from 'react-router'
import { appCopy, useLocale, type AppMessages } from '../../shared/i18n/locale'
import { useAuth } from '../auth/auth'
import './Samples.css'

export const VIEW_SAMPLES_ACTION = 'sample:view_list_detail'
export const EXPORT_SAMPLES_ACTION = 'sample:export_records'
const CREATE_SAMPLES_ACTION = 'sample:import_create'
const UPDATE_SAMPLES_ACTION = 'sample:import_results'
export const ADD_SAMPLE_ACTION = 'sample:create'
export const EDIT_SAMPLE_ACTION = 'sample:edit'
const DELETE_SAMPLE_ACTION = 'sample:delete'
const ADVANCE_PROCESS_ACTION = 'sample:advance_process'

type SamplesAction = typeof VIEW_SAMPLES_ACTION | typeof EXPORT_SAMPLES_ACTION | typeof CREATE_SAMPLES_ACTION | typeof UPDATE_SAMPLES_ACTION
  | typeof ADD_SAMPLE_ACTION | typeof EDIT_SAMPLE_ACTION | typeof DELETE_SAMPLE_ACTION | typeof ADVANCE_PROCESS_ACTION
type SampleScope = 'own_samples' | 'lab_all_samples'
type GuardedAction = typeof VIEW_SAMPLES_ACTION | typeof EXPORT_SAMPLES_ACTION | typeof ADD_SAMPLE_ACTION | typeof EDIT_SAMPLE_ACTION | 'import'

/** Page title shown to guests and to accounts without the guarded action. */
const guardCopy: Readonly<Record<GuardedAction, { signIn: keyof AppMessages; denied: keyof AppMessages }>> = {
  [VIEW_SAMPLES_ACTION]: { signIn: 'signInRequired', denied: 'accessDenied' },
  [EXPORT_SAMPLES_ACTION]: { signIn: 'exportSignIn', denied: 'exportDenied' },
  import: { signIn: 'importSignIn', denied: 'importDenied' },
  [ADD_SAMPLE_ACTION]: { signIn: 'addSignIn', denied: 'addDenied' },
  [EDIT_SAMPLE_ACTION]: { signIn: 'editSignIn', denied: 'editDenied' },
}

export type SamplesOutletContext = {
  readonly token: string
  readonly scope: SampleScope
  readonly signInAgain: () => void
  readonly canExport: boolean
  readonly canCreate: boolean
  readonly canUpdate: boolean
  readonly canView: boolean
  readonly canAddSample: boolean
  /** Scope of sample:edit, or null when the account cannot edit. */
  readonly editScope: SampleScope | null
  readonly canDelete: boolean
  /** sample:advance_process: shows the administrator's "Approve next step" card. */
  readonly canAdvanceProcess: boolean
  readonly userId: number
}

function findSampleScope(
  permissions: readonly { readonly action: string; readonly data_scope: string }[],
  action: SamplesAction,
): SampleScope | null {
  const granted = permissions.find((permission) => permission.action === action)
  if (!granted) return null
  const scope = granted.data_scope
  return scope === 'own_samples' || scope === 'lab_all_samples' ? scope : null
}

function BoundaryMessage({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <section className="mx-auto max-w-[1440px] px-4 pt-28 pb-20 sm:px-10 lg:px-12">
      <div className="ws-state mx-auto max-w-xl">
        <span className="ws-state-icon">
          <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="11" width="18" height="11" rx="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </svg>
        </span>
        <h1 className="ws-state-title text-xl">{title}</h1>
        {action}
      </div>
    </section>
  )
}

function LoadingStatus() {
  const { locale } = useLocale()
  return (
    <section className="mx-auto flex min-h-[60vh] max-w-[1440px] flex-col items-center justify-center gap-3 px-4 pt-24 pb-20 text-center">
      <svg viewBox="0 0 24 24" className="ws-spinner size-8 text-brand" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
        <path d="M21 12a9 9 0 1 1-6.2-8.56" />
      </svg>
      <output className="text-sm font-bold text-editorial">{appCopy[locale].loading}</output>
    </section>
  )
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

export function SamplesBoundary({
  onOpenSignIn,
  action = VIEW_SAMPLES_ACTION,
}: { onOpenSignIn: () => void; action?: GuardedAction }) {
  const { locale } = useLocale()
  const { session, initializing, forgetSession } = useAuth()
  const t = appCopy[locale]
  const signInTitle = t[guardCopy[action].signIn]
  const accessDenied = t[guardCopy[action].denied]

  if (initializing) return <LoadingStatus />
  if (!session) {
    return (
      <BoundaryMessage
        title={signInTitle}
        action={(
          <button
            type="button"
            className="ws-control ws-primary"
            onClick={onOpenSignIn}
          >
            {t.signIn}
          </button>
        )}
      />
    )
  }

  const createScope = findSampleScope(session.permissions, CREATE_SAMPLES_ACTION)
  const updateScope = findSampleScope(session.permissions, UPDATE_SAMPLES_ACTION)
  const viewScope = findSampleScope(session.permissions, VIEW_SAMPLES_ACTION)
  const scope = action === 'import' ? updateScope ?? createScope : findSampleScope(session.permissions, action)
  if (!scope) return <BoundaryMessage title={accessDenied} />

  function signInAgain() {
    forgetSession()
    onOpenSignIn()
  }

  const canExport = findSampleScope(session.permissions, EXPORT_SAMPLES_ACTION) !== null
  const editScope = findSampleScope(session.permissions, EDIT_SAMPLE_ACTION)
  const canAddSample = findSampleScope(session.permissions, ADD_SAMPLE_ACTION) !== null
  const canDelete = findSampleScope(session.permissions, DELETE_SAMPLE_ACTION) !== null
  const canAdvanceProcess = findSampleScope(session.permissions, ADVANCE_PROCESS_ACTION) !== null
  const sessionKey = [session.user.id, scope, createScope, updateScope, viewScope, editScope, canAddSample, canDelete, canAdvanceProcess].join(':')
  return <SamplesSession key={sessionKey} token={session.accessToken} scope={scope} signInAgain={signInAgain}
    canExport={canExport} canCreate={createScope !== null} canUpdate={updateScope !== null} canView={viewScope !== null}
    canAddSample={canAddSample} editScope={editScope} canDelete={canDelete} canAdvanceProcess={canAdvanceProcess} userId={session.user.id} />
}
