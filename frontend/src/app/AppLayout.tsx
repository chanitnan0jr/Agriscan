import { useEffect, useRef, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { useAuth } from '../features/auth/auth'
import { SignInDialog } from '../features/auth/SignInDialog'
import { appCopy, useLocale } from '../shared/i18n/locale'
import '../shared/ui/workspace.css'
import { AppFooter } from './AppFooter'
import { AppHeader } from './AppHeader'
import { activeNavItem, SHELL_VARIANT, visibleNavItems, type NavItem, type ShellVariant } from './shell'
import { useTheme } from './useTheme'

function LayoutContent({ children, openSignIn }: { children: AppLayoutProps['children']; openSignIn: () => void }) {
  return typeof children === 'function' ? children(openSignIn) : children
}

type AppLayoutProps = {
  children: ReactNode | ((onOpenSignIn: () => void) => ReactNode)
  variant?: ShellVariant
  homeSectionPrefix?: string
  headerHidden?: boolean
  focusKey?: string | undefined
}

function WorkspaceRail({ items, active, headerHidden }: { items: readonly NavItem[]; active: NavItem | null; headerHidden: boolean }) {
  const { locale } = useLocale()
  const t = appCopy[locale]
  return (
    <nav aria-label={t.workspace} className={`fixed bottom-0 left-0 z-10 hidden w-16 flex-col items-center gap-2 border-r border-black/10 bg-surface pt-4 sm:flex ${headerHidden ? 'top-0' : 'top-15'}`}>
      {items.map((item) => (
        <Link
          key={item.id}
          to={item.path}
          aria-label={t[item.label]}
          title={t[item.label]}
          aria-current={item.id === active?.id ? 'page' : undefined}
          className="grid size-10 place-items-center rounded-md hover:bg-brand/8 aria-[current=page]:bg-brand/10 aria-[current=page]:text-brand"
        >
          <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d={item.icon} /></svg>
        </Link>
      ))}
    </nav>
  )
}

export function AppLayout({
  children,
  variant = SHELL_VARIANT,
  headerHidden = false,
  homeSectionPrefix = '',
  focusKey,
}: AppLayoutProps) {
  const { locale } = useLocale()
  const { can } = useAuth()
  const { pathname } = useLocation()
  const { dark, toggle } = useTheme()
  const login = useRef<HTMLDialogElement>(null)
  const mainRef = useRef<HTMLElement>(null)
  const workspace = variant === 'workspace'
  const items = visibleNavItems(can)
  const active = activeNavItem(pathname)

  useEffect(() => {
    if (focusKey) mainRef.current?.focus()
  }, [focusKey])

  const openSignIn = () => login.current?.showModal()

  return (
    <div className={`flex min-h-screen flex-col bg-canvas text-body${workspace ? ' ws-shell' : ''}`}>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-0 focus:left-0 focus:z-30 focus:bg-accent focus:p-3 focus:text-brand"
      >
        {appCopy[locale].skip}
      </a>

      {!headerHidden && (
        <AppHeader
          variant={variant}
          items={items}
          active={active}
          dark={dark}
          onToggleDark={toggle}
          onOpenSignIn={openSignIn}
          homeSectionPrefix={homeSectionPrefix}
        />
      )}

      {workspace && <WorkspaceRail items={items} active={active} headerHidden={headerHidden} />}
      <main ref={mainRef} id="main-content" tabIndex={-1} className={workspace ? 'min-w-0 flex-1 sm:ml-16' : 'flex-1'}>
        <LayoutContent openSignIn={openSignIn}>{children}</LayoutContent>
      </main>

      <div className={workspace ? 'sm:ml-16' : undefined}><AppFooter homeSectionPrefix={homeSectionPrefix} /></div>
      <SignInDialog dialog={login} />
    </div>
  )
}
