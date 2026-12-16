import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../features/auth/auth'
import { DevRoleSwitcher } from '../features/auth/DevRoleSwitcher'
import emblem from '../shared/assets/thammasat-emblem.webp'
import { appCopy, useLocale, type AppMessages } from '../shared/i18n/locale'
import { LanguageSwitch } from '../shared/ui/LanguageSwitch'
import type { NavItem, ShellVariant } from './shell'

type AppHeaderProps = {
  variant: ShellVariant
  items: readonly NavItem[]
  active: NavItem | null
  homeSectionPrefix?: string
  dark: boolean
  onToggleDark: () => void
  onOpenSignIn: () => void
}

const editorialLink = 'hover:text-brand aria-[current=page]:text-brand aria-[current=page]:underline aria-[current=page]:decoration-accent aria-[current=page]:decoration-2 aria-[current=page]:underline-offset-6'

function HomeLink({
  prefix,
  ariaLabel,
  ariaCurrent,
  className,
  onClick,
  children,
}: {
  prefix: string
  ariaLabel?: string | undefined
  ariaCurrent?: 'page' | undefined
  className: string
  onClick: () => void
  children: ReactNode
}) {
  if (prefix) {
    return (
      <Link to={`${prefix}#main-content`} aria-label={ariaLabel} aria-current={ariaCurrent} onClick={onClick} className={className}>
        {children}
      </Link>
    )
  }
  return (
    <a href="#main-content" aria-label={ariaLabel} aria-current={ariaCurrent} onClick={onClick} className={className}>
      {children}
    </a>
  )
}

function NavItemLink({ item, active, homeSectionPrefix, className, onClick, children }: {
  item: NavItem
  active: NavItem | null
  homeSectionPrefix: string
  className: string
  onClick: () => void
  children: ReactNode
}) {
  const current = item.id === active?.id ? 'page' : undefined
  if (item.id === 'home') {
    return <HomeLink prefix={homeSectionPrefix} ariaCurrent={current} onClick={onClick} className={className}>{children}</HomeLink>
  }
  return <Link to={item.path} aria-current={current} onClick={onClick} className={className}>{children}</Link>
}

function MobileNav({
  open,
  messages,
  items,
  active,
  homeSectionPrefix,
  onClose,
}: {
  open: boolean
  messages: AppMessages
  items: readonly NavItem[]
  active: NavItem | null
  homeSectionPrefix: string
  onClose: () => void
}) {
  return (
    <nav
      id="app-menu"
      aria-label={messages.menu}
      hidden={!open}
      className="border-t border-brand/10 bg-canvas/95 px-4 py-3 backdrop-blur-xl md:hidden"
    >
      {items.map((item) => (
        <NavItemLink
          key={item.id}
          item={item}
          active={active}
          homeSectionPrefix={homeSectionPrefix}
          onClick={onClose}
          className="block border-b border-brand/10 py-2.5 text-sm font-semibold text-brand last:border-0 aria-[current=page]:underline"
        >
          {messages[item.label]}
        </NavItemLink>
      ))}
      <div className="mt-3 sm:hidden">
        <LanguageSwitch />
      </div>
    </nav>
  )
}

function WorkspaceBreadcrumb({ messages, active, homeSectionPrefix, onClose }: {
  messages: AppMessages
  active: NavItem | null
  homeSectionPrefix: string
  onClose: () => void
}) {
  const page = active && active.id !== 'home' ? active : null
  return (
    <nav aria-label={messages.mainNav} className="mr-auto hidden items-center gap-3 border-l border-black/10 pl-4 text-sm md:flex">
      <HomeLink prefix={homeSectionPrefix} ariaLabel={messages.home} ariaCurrent={active?.id === 'home' ? 'page' : undefined} onClick={onClose} className="hover:text-brand">
        {messages.workspace}
      </HomeLink>
      {page && (
        <>
          {page.section && <span className="text-muted">/ {messages[page.section]} /</span>}
          <Link to={page.path} aria-current="page" className="font-semibold text-brand">{messages[page.label]}</Link>
        </>
      )}
    </nav>
  )
}

function EditorialNav({ messages, items, active, homeSectionPrefix, onClose }: {
  messages: AppMessages
  items: readonly NavItem[]
  active: NavItem | null
  homeSectionPrefix: string
  onClose: () => void
}) {
  return (
    <nav aria-label={messages.mainNav} className="hidden items-center gap-6 text-sm font-semibold md:flex">
      {items.map((item) => (
        <NavItemLink key={item.id} item={item} active={active} homeSectionPrefix={homeSectionPrefix} onClick={onClose} className={editorialLink}>
          {messages[item.label]}
        </NavItemLink>
      ))}
    </nav>
  )
}

function ThemeIcon({ dark }: { dark: boolean }) {
  if (dark) {
    return (
      <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" data-icon="sun">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" data-icon="moon">
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
    </svg>
  )
}

export function AppHeader({ variant, items, active, dark, onToggleDark, onOpenSignIn, homeSectionPrefix = '' }: AppHeaderProps) {
  const { locale } = useLocale()
  const { session, initializing } = useAuth()
  const [mobileOpen, setMobileOpen] = useState(false)
  const t = appCopy[locale]
  const closeMobile = () => setMobileOpen(false)
  const workspace = variant === 'workspace'
  const navProps = { messages: t, active, homeSectionPrefix, onClose: closeMobile }

  return (
    <header className={workspace ? 'fixed inset-x-0 top-0 z-20 w-full border-b border-black/10 bg-surface' : 'fixed inset-x-0 top-0 z-20 w-full border-b border-brand/15 bg-surface/95 shadow-header backdrop-blur-xl'}>
      <div className={workspace ? 'flex min-h-15 w-full items-center justify-between gap-3 px-4 sm:px-6' : 'flex w-full items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8'}>
        <HomeLink
          prefix={homeSectionPrefix}
          ariaLabel={`CoE-GFS — ${t.university}`}
          onClick={closeMobile}
          className="flex shrink-0 items-center gap-2.5"
        >
          <img src={emblem} alt="" width={500} height={500} className="h-8 w-auto sm:h-[38px]" />
          <span className={workspace ? 'flex items-center gap-2.5 leading-tight' : 'flex flex-col leading-tight'}>
            <span className="text-lg font-bold tracking-tight text-brand">CoE-GFS</span>
            <span className={workspace ? 'hidden border-l border-current/15 pl-2.5 text-sm font-medium lg:block' : 'hidden text-[11px] font-semibold text-muted sm:block'}>{t.university}</span>
          </span>
        </HomeLink>

        {workspace ? <WorkspaceBreadcrumb {...navProps} /> : <EditorialNav {...navProps} items={items} />}

        <div className="flex items-center gap-1.5 sm:gap-2">
          <div className="hidden sm:block">
            <LanguageSwitch />
          </div>
          <button
            type="button"
            aria-label={t.theme}
            aria-pressed={dark}
            onClick={onToggleDark}
            className="inline-flex size-9 cursor-pointer items-center justify-center rounded-full border border-brand/20 bg-canvas text-brand transition-colors hover:bg-brand/10"
          >
            <ThemeIcon dark={dark} />
          </button>
          {import.meta.env.DEV && <DevRoleSwitcher />}
          <button
            type="button"
            disabled={initializing}
            aria-busy={initializing}
            onClick={onOpenSignIn}
            className={workspace ? 'cursor-pointer rounded-md border border-transparent px-2 py-2 text-xs font-semibold hover:bg-brand/8 disabled:cursor-wait disabled:opacity-60' : 'cursor-pointer rounded-full border border-brand px-2.5 py-2 text-xs font-bold text-brand hover:bg-brand/10 disabled:cursor-wait disabled:opacity-60 sm:px-4'}
          >
            {session ? <>{session.user.name}{workspace && <> <span className="sr-only font-normal text-muted lg:not-sr-only lg:ml-2 lg:border-l lg:border-brand/15 lg:pl-2">{session.user.role === 'administrator' ? t.administrator : t.researcher}</span></>}</> : t.signIn}
          </button>
          <button
            type="button"
            aria-label={t.menu}
            aria-expanded={mobileOpen}
            aria-controls="app-menu"
            onClick={() => setMobileOpen((open) => !open)}
            className="size-8 cursor-pointer rounded-full text-lg text-brand hover:bg-brand/10 md:hidden"
          >
            {mobileOpen ? '×' : '☰'}
          </button>
        </div>
      </div>
      <MobileNav open={mobileOpen} {...navProps} items={items} />
    </header>
  )
}
