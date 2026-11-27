import { useEffect, useRef, type ReactNode } from 'react'
import { NavLink } from 'react-router'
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
  samplesWorkspace?: boolean
}

function SamplesRail() {
  const { locale } = useLocale()
  const t = appCopy[locale]
  const link = 'grid size-10 place-items-center rounded-md hover:bg-brand/8 aria-[current=page]:bg-brand/10 aria-[current=page]:text-brand'
  return (
    <nav aria-label={t.workspace} className="fixed bottom-0 left-0 top-15 hidden w-16 flex-col items-center gap-2 border-r border-black/10 bg-surface pt-4 sm:flex">
      <NavLink to="/" end aria-label={t.home} title={t.home} className={link}>
        <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m3 10 9-7 9 7v10H3zM9 20v-7h6v7" /></svg>
      </NavLink>
      <NavLink to="/samples" aria-label={t.samples} title={t.samples} className={link}>
        <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M9 3h6m-5 0v7l-5 8a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-8V3M8 15h8" /></svg>
      </NavLink>
      <NavLink to="/dashboard" aria-label={t.dashboard} title={t.dashboard} className={link}>
        <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 20h16M7 17v-5m5 5V8m5 9V4" />
        </svg>
      </NavLink>
    </nav>
  )
}

export function AppLayout({
  children,
  headerHidden = false,
  showSamples = false,
  homeSectionPrefix = '',
  focusKey,
  samplesWorkspace = false,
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
    <div className={`flex min-h-screen flex-col bg-canvas text-body${samplesWorkspace ? ' samples-shell' : ''}`}>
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
          samplesWorkspace={samplesWorkspace}
        />
      )}

      {samplesWorkspace && showSamples && <SamplesRail />}
      <main ref={mainRef} id="main-content" tabIndex={-1} className={samplesWorkspace && showSamples ? 'min-w-0 flex-1 sm:ml-16' : 'flex-1'}>
        <LayoutContent openSignIn={openSignIn}>{children}</LayoutContent>
      </main>

      <div className={samplesWorkspace && showSamples ? 'sm:ml-16' : undefined}><AppFooter homeSectionPrefix={homeSectionPrefix} /></div>
      <SignInDialog dialog={login} />
    </div>
  )
}
