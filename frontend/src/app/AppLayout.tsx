import { useEffect, useRef, type ReactNode } from 'react'
import { SignInDialog } from '../features/auth/SignInDialog'
import { appCopy, useLocale } from '../shared/i18n/locale'
import { AppFooter } from './AppFooter'
import { AppHeader } from './AppHeader'
import { useTheme } from './useTheme'

function LayoutContent({ children, openSignIn }: { children: AppLayoutProps['children']; openSignIn: () => void }) {
  return typeof children === 'function' ? children(openSignIn) : children
}

type AppLayoutProps = {
  children: ReactNode | ((onOpenSignIn: () => void) => ReactNode)
  showSamples?: boolean
  homeSectionPrefix?: string
  headerHidden?: boolean
  focusKey?: string | undefined
}

export function AppLayout({
  children,
  headerHidden = false,
  showSamples = false,
  homeSectionPrefix = '',
  focusKey,
}: AppLayoutProps) {
  const { locale } = useLocale()
  const { dark, toggle } = useTheme()
  const login = useRef<HTMLDialogElement>(null)
  const mainRef = useRef<HTMLElement>(null)

  useEffect(() => {
    if (focusKey) mainRef.current?.focus()
  }, [focusKey])

  const openSignIn = () => login.current?.showModal()

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-body">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-0 focus:left-0 focus:z-30 focus:bg-accent focus:p-3 focus:text-brand"
      >
        {appCopy[locale].skip}
      </a>

      {!headerHidden && (
        <AppHeader
          dark={dark}
          onToggleDark={toggle}
          onOpenSignIn={openSignIn}
          showSamples={showSamples}
          homeSectionPrefix={homeSectionPrefix}
        />
      )}

      <main ref={mainRef} id="main-content" tabIndex={-1} className="flex-1">
        <LayoutContent openSignIn={openSignIn}>{children}</LayoutContent>
      </main>

      <AppFooter homeSectionPrefix={homeSectionPrefix} />
      <SignInDialog dialog={login} />
    </div>
  )
}
