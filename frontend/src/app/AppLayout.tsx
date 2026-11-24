import { useRef, useState, type ReactNode } from 'react'
import { SignInDialog } from '../features/auth/SignInDialog'
import { appCopy, useLocale } from '../shared/i18n/locale'
import { AppFooter } from './AppFooter'
import { AppHeader } from './AppHeader'

type AppLayoutProps = {
  children: ReactNode
  headerHidden?: boolean
}

export function AppLayout({ children, headerHidden = false }: AppLayoutProps) {
  const { locale } = useLocale()
  const [dark, setDark] = useState(false)
  const login = useRef<HTMLDialogElement>(null)

  return (
    <div className={`flex min-h-screen flex-col bg-canvas text-body${dark ? ' app-dark' : ''}`}>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-0 focus:left-0 focus:z-30 focus:bg-accent focus:p-3 focus:text-brand"
      >
        {appCopy[locale].skip}
      </a>

      {!headerHidden && (
        <AppHeader
          dark={dark}
          onToggleDark={() => setDark((prev) => !prev)}
          onOpenSignIn={() => login.current?.showModal()}
        />
      )}

      <main id="main-content" tabIndex={-1} className="flex-1">
        {children}
      </main>

      <AppFooter />
      <SignInDialog dialog={login} />
    </div>
  )
}
