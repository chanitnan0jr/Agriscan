import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'
import type { ThemeControl } from '../features/account/Preferences'
import { useAuth } from '../features/auth/auth'
import { SignInDialog } from '../features/auth/SignInDialog'
import { readSampleID } from '../features/samples/sampleCriteria'
import { appCopy, useLocale, type AppMessages } from '../shared/i18n/locale'
import '../shared/ui/workspace.css'
import { AppFooter } from './AppFooter'
import { AppHeader } from './AppHeader'
import { activeNavItem, visibleNavItems, type NavItem, type ShellVariant } from './shell'
import { useTheme } from './useTheme'

const SIDEBAR_PREF_KEY = 'agriscan.sidebar-collapsed'

function readSidebarCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_PREF_KEY) === 'true'
  } catch {
    return false
  }
}

function deriveBreadcrumbSub(pathname: string, params: URLSearchParams, t: AppMessages): { subLabel?: string; subLabelMono?: boolean } {
  if (pathname === '/samples/detail') {
    const id = readSampleID(params)
    return id ? { subLabel: id, subLabelMono: true } : {}
  }
  if (pathname === '/samples/new') return { subLabel: t.addSample }
  if (pathname === '/samples/edit') {
    const id = readSampleID(params)
    return id ? { subLabel: id, subLabelMono: true } : { subLabel: t.editSample }
  }
  if (pathname === '/guide/api') return { subLabel: t.apiReference }
  return {}
}

type SidebarSection = Exclude<NavItem['section'], null>

function groupBySection(items: readonly NavItem[]): { section: SidebarSection; items: NavItem[] }[] {
  const groups: { section: SidebarSection; items: NavItem[] }[] = []
  for (const item of items) {
    if (item.section === null) continue
    const last = groups[groups.length - 1]
    if (last && last.section === item.section) last.items.push(item)
    else groups.push({ section: item.section, items: [item] })
  }
  return groups
}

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

function SidebarLink({ item, active, collapsed, label }: {
  item: NavItem; active: NavItem | null; collapsed: boolean; label: string
}) {
  return (
    <Link
      to={item.path}
      aria-label={label}
      title={label}
      aria-current={item.id === active?.id ? 'page' : undefined}
      className="ws-sidebar-item"
    >
      <svg className="size-[17px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={item.icon} />
      </svg>
      {!collapsed && <span className="truncate">{label}</span>}
    </Link>
  )
}

function WorkspaceRail({ items, active, collapsed, onToggle }: {
  items: readonly NavItem[]; active: NavItem | null; collapsed: boolean; onToggle: () => void
}) {
  const { locale } = useLocale()
  const t = appCopy[locale]
  const homeItem = items.find(({ id }) => id === 'home')
  // Pages outside any section, such as the guide, sit at the foot of the sidebar.
  const footItems = items.filter(({ id, section }) => section === null && id !== 'home')
  const groups = groupBySection(items)
  const toggleLabel = collapsed ? t.expandSidebar : t.collapseSidebar

  return (
    <nav aria-label={t.workspace} data-collapsed={collapsed ? 'true' : 'false'} className="ws-sidebar hidden flex-col md:flex">
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-2.5">
        {groups.map(({ section, items: groupItems }) => (
          <div key={section}>
            {!collapsed && <p className="ws-sidebar-group">{t[section]}</p>}
            <div className="grid gap-0.5">
              {groupItems.map((item) => (
                <SidebarLink key={item.id} item={item} active={active} collapsed={collapsed} label={t[item.label]} />
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="grid gap-1 border-t border-[var(--ws-border)] p-2.5">
        {footItems.map((item) => (
          <SidebarLink key={item.id} item={item} active={active} collapsed={collapsed} label={t[item.label]} />
        ))}
        {homeItem && <SidebarLink item={homeItem} active={active} collapsed={collapsed} label={t.publicHome} />}
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          aria-label={toggleLabel}
          title={toggleLabel}
          className="ws-sidebar-item"
        >
          <svg className="size-[17px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={collapsed ? 'M13 17l5-5-5-5M6 17l5-5-5-5' : 'M11 17l-5-5 5-5M18 17l-5-5 5-5'} />
          </svg>
          {!collapsed && <span>{toggleLabel}</span>}
        </button>
      </div>
    </nav>
  )
}

export function AppLayout({
  children,
  variant = 'workspace',
  homeSectionPrefix = '',
  focusKey,
  locked = false,
  notice = null,
}: AppLayoutProps) {
  const { locale } = useLocale()
  const { can } = useAuth()
  const { pathname } = useLocation()
  const [searchParams] = useSearchParams()
  const { dark, toggle } = useTheme()
  const [collapsed, setCollapsed] = useState(readSidebarCollapsed)
  const theme = useMemo(() => ({ dark, toggle }), [dark, toggle])
  const login = useRef<HTMLDialogElement>(null)
  const mainRef = useRef<HTMLElement>(null)
  const t = appCopy[locale]
  const workspace = variant === 'workspace'
  const items = locked ? [] : visibleNavItems(can)
  const active = locked ? null : activeNavItem(pathname)
  const rail = workspace && !locked
  const railOffset = rail ? (collapsed ? 'md:ml-16' : 'md:ml-[14.25rem]') : undefined
  const sub = workspace && !locked ? deriveBreadcrumbSub(pathname, searchParams, t) : {}

  function toggleSidebar() {
    setCollapsed((prev) => {
      const next = !prev
      try {
        localStorage.setItem(SIDEBAR_PREF_KEY, String(next))
      } catch {
        // Ignore unavailable storage; UI state still updates for this session.
      }
      return next
    })
  }

  useEffect(() => {
    if (focusKey) mainRef.current?.focus()
  }, [focusKey])

  const openSignIn = () => login.current?.showModal()

  return (
    <div className={`flex min-h-screen flex-col bg-canvas text-body${workspace ? ' ws-shell' : ''}`}>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-0 focus:left-0 focus:z-30 focus:bg-accent focus:p-3 focus:text-brand-surface"
      >
        {t.skip}
      </a>

      <AppHeader
        variant={variant}
        items={items}
        active={active}
        subLabel={sub.subLabel}
        subLabelMono={sub.subLabelMono}
        dark={dark}
        onToggleDark={toggle}
        onOpenSignIn={openSignIn}
        homeSectionPrefix={homeSectionPrefix}
      />

      <AppNotice notice={notice} onDismissed={() => mainRef.current?.focus()} />
      {rail && <WorkspaceRail items={items} active={active} collapsed={collapsed} onToggle={toggleSidebar} />}
      <main ref={mainRef} id="main-content" tabIndex={-1} className={railOffset ? `min-w-0 flex-1 ${railOffset}` : 'flex-1'}>
        <LayoutContent openSignIn={openSignIn} theme={theme}>{children}</LayoutContent>
      </main>

      <div className={railOffset}><AppFooter homeSectionPrefix={homeSectionPrefix} compact={workspace} /></div>
      <SignInDialog dialog={login} />
    </div>
  )
}
