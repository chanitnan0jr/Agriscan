import { QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'
import { createQueryClient } from '../../shared/api/queryClient'
import { appCopy, useLocale } from '../../shared/i18n/locale'
import { AuthGate } from '../auth/AuthGate'
import { useAuth, type AuthSession } from '../auth/auth'
import { UsersWorkspace } from './UsersWorkspace'

const MANAGE_USERS_ACTION = 'user:manage'

function UsersSession({ session, onSignIn }: { session: AuthSession; onSignIn: () => void }) {
  const [client] = useState(() => createQueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000, refetchOnWindowFocus: false } } }))
  return (
    <QueryClientProvider client={client}>
      <UsersWorkspace session={session} onSignIn={onSignIn} />
    </QueryClientProvider>
  )
}

/** /users: administrators (user:manage) manage accounts. Guests get a sign-in prompt, other accounts an access-denied message. */
export default function UsersPage({ onOpenSignIn }: { onOpenSignIn: () => void }) {
  const { locale } = useLocale()
  const t = appCopy[locale]
  const { forgetSession } = useAuth()
  function signInAgain() {
    forgetSession()
    onOpenSignIn()
  }
  return (
    <AuthGate action={MANAGE_USERS_ACTION} onOpenSignIn={onOpenSignIn} signInTitle={t.usersSignIn} deniedTitle={t.usersDenied}>
      {(session) => <UsersSession key={session.user.id} session={session} onSignIn={signInAgain} />}
    </AuthGate>
  )
}
