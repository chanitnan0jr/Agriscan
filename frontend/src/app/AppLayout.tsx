import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import type { ThemeControl } from '../features/account/Preferences'
import { useAuth } from '../features/auth/auth'
import { SignInDialog } from '../features/auth/SignInDialog'
import { appCopy, useLocale } from '../shared/i18n/locale'
import '../shared/ui/workspace.css'
import { AppFooter } from './AppFooter'
import { AppHeader } from './AppHeader'
import { activeNavItem, SHELL_VARIANT, visibleNavItems, type NavItem, type ShellVariant } from './shell'
import { useTheme } from './useTheme'

function LayoutContent({ children, openSignIn, theme }: { children: AppLayoutProps['children']; openSignIn: () => void; theme: ThemeControl }) {
  return typeof children === 'function' ? children(openSignIn, theme) : children
}

type AppLayoutProps = {
  /** A function receives the sign-in opener and the theme state, so pages share the header's single source of truth. */
  children: ReactNode | ((onOpenSignIn: () => void, theme: ThemeControl) => ReactNode)
  variant?: ShellVariant
  homeSectionPrefix?: string
  focusKey?: string | undefined
  /** Hides navigation (menu, rail, breadcrumb) while the only allowed screen is "set your own password". */
  locked?: boolean
  /** A message that must outlive the screen that caused it. */
  notice?: { readonly text: string; readonly onDismiss: () => void } | null
}

/** The live region is always mounted, so assistive technology announces text that arrives in it. */
function AppNotice({ notice, onDismissed }: { notice: AppLayoutProps['notice']; onDismissed: () => void }) {
  const { locale } = useLocale()
  return (
    <div aria-live="polite" className="fixed inset-x-4 top-18 z-20 mx-auto max-w-xl sm:left-20">
      {notice && (
        <div className="ws-notice shadow-modal">
          <div className="flex items-center justify-between gap-3">
            <p>{notice.text}</p>
            <button type="button" className="ws-control shrink-0" onClick={() => { notice.onDismiss(); onDismissed() }}>{appCopy[locale].dismiss}</button>
          </div>
        </div>
      )}
    </div>
  )
}

function WorkspaceRail({ items, active }: { items: readonly NavItem[]; active: NavItem | null }) {
  const { locale } = useLocale()
  const t = appCopy[locale]
  return (
    <nav aria-label={t.workspace} className="fixed top-15 bottom-0 left-0 z-10 hidden w-16 flex-col items-center gap-2 overflow-y-auto [scrollbar-width:thin] border-r border-black/10 bg-surface pt-4 sm:flex">
      {items.map((item) => (
        <Link
          key={item.id}
          to={item.path}
          aria-label={t[item.label]}
          title={t[item.label]}
          aria-current={item.id === active?.id ? 'page' : undefined}
          className="grid size-10 shrink-0 place-items-center rounded-md hover:bg-brand/8 aria-[current=page]:bg-brand/10 aria-[current=page]:text-brand"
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
  homeSectionPrefix = '',
  focusKey,
  locked = false,
  notice = null,
}: AppLayoutProps) {
  const { locale } = useLocale()
  const { can } = useAuth()
  const { pathname } = useLocation()
  const { dark, toggle } = useTheme()
  const theme = useMemo(() => ({ dark, toggle }), [dark, toggle])
  const login = useRef<HTMLDialogElement>(null)
  const mainRef = useRef<HTMLElement>(null)
  const workspace = variant === 'workspace'
  const items = locked ? [] : visibleNavItems(can)
  const active = locked ? null : activeNavItem(pathname)
  const rail = workspace && !locked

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

      <AppHeader
        variant={variant}
        items={items}
        active={active}
        dark={dark}
        onToggleDark={toggle}
        onOpenSignIn={openSignIn}
        homeSectionPrefix={homeSectionPrefix}
      />

      <AppNotice notice={notice} onDismissed={() => mainRef.current?.focus()} />
      {rail && <WorkspaceRail items={items} active={active} />}
      <main ref={mainRef} id="main-content" tabIndex={-1} className={rail ? 'min-w-0 flex-1 sm:ml-16' : 'flex-1'}>
        <LayoutContent openSignIn={openSignIn} theme={theme}>{children}</LayoutContent>
      </main>

      <div className={rail ? 'sm:ml-16' : undefined}><AppFooter homeSectionPrefix={homeSectionPrefix} /></div>
      <SignInDialog dialog={login} />
    </div>
  )
}
