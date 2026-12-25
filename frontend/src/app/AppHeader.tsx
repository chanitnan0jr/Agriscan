import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useAuth, type AuthSession } from '../features/auth/auth'
import { DevAccountSwitcher } from '../features/dev-accounts/DevAccountSwitcher'
import emblem from '../shared/assets/thammasat-emblem.webp'
import { appCopy, useLocale, type AppMessages, roleLabel } from '../shared/i18n/locale'
import { LanguageSwitch } from '../shared/ui/LanguageSwitch'
import type { NavItem, ShellVariant } from './shell'

type AppHeaderProps = {
  variant: ShellVariant
  items: readonly NavItem[]
  active: NavItem | null
  subLabel?: string | undefined
  subLabelMono?: boolean | undefined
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
      className="border-t border-[var(--ws-border)] bg-surface/95 px-4 py-3 backdrop-blur-xl md:hidden"
    >
      {items.map((item) => (
        <NavItemLink
          key={item.id}
          item={item}
          active={active}
          homeSectionPrefix={homeSectionPrefix}
          onClick={onClose}
          className="block border-b border-[var(--ws-border)] py-2.5 text-sm font-semibold text-brand last:border-0 aria-[current=page]:underline"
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

function WorkspaceBreadcrumb({ messages, active, subLabel, subLabelMono, homeSectionPrefix, onClose }: {
  messages: AppMessages
  active: NavItem | null
  subLabel?: string | undefined
  subLabelMono?: boolean | undefined
  homeSectionPrefix: string
  onClose: () => void
}) {
  const page = active && active.id !== 'home' ? active : null
  return (
    <nav aria-label={messages.mainNav} className="mr-auto hidden min-w-0 items-center gap-2.5 border-l border-[var(--ws-border)] pl-4 text-sm md:flex">
      <HomeLink prefix={homeSectionPrefix} ariaLabel={messages.home} ariaCurrent={active?.id === 'home' ? 'page' : undefined} onClick={onClose} className="shrink-0 text-muted hover:text-body">
        {messages.workspace}
      </HomeLink>
      {page && (
        <>
          {page.section && <span className="shrink-0 text-muted">/ {messages[page.section]} /</span>}
          {subLabel ? (
            <>
              <Link to={page.path} className="shrink-0 text-muted hover:text-body">{messages[page.label]}</Link>
              <span className="shrink-0 text-muted" aria-hidden="true">/</span>
              <span aria-current="page" className={`truncate font-semibold text-body${subLabelMono ? ' font-mono text-[13px]' : ''}`}>{subLabel}</span>
            </>
          ) : (
            <Link to={page.path} aria-current="page" className="truncate font-semibold text-brand">{messages[page.label]}</Link>
          )}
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
  if (!dark) {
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

function ProfileButton({ session, initializing, messages, onOpen }: {
  session: AuthSession | null
  initializing: boolean
  messages: AppMessages
  onOpen: () => void
}) {
  const { locale } = useLocale()
  const busy = { disabled: initializing, 'aria-busy': initializing, onClick: onOpen } as const
  if (!session) {
    return <button type="button" {...busy} className="ws-pill">{messages.signIn}</button>
  }
  const { name, role } = session.user
  const roleName = roleLabel(role, locale)
  return (
    <button
      type="button"
      {...busy}
      aria-label={`${name} — ${roleName}`}
      className="grid size-9 cursor-pointer place-items-center rounded-full bg-success/12 text-sm font-semibold text-success disabled:cursor-wait disabled:opacity-60"
    >
      {Array.from(name.trim())[0]?.toUpperCase() ?? '?'}
    </button>
  )
}

export function AppHeader({ variant, items, active, subLabel, subLabelMono, dark, onToggleDark, onOpenSignIn, homeSectionPrefix = '' }: AppHeaderProps) {
  const { locale } = useLocale()
  const { session, initializing, login, logout } = useAuth()
  const [mobileOpen, setMobileOpen] = useState(false)
  const t = appCopy[locale]
  const closeMobile = () => setMobileOpen(false)
  const workspace = variant === 'workspace'
  const navProps = { messages: t, active, homeSectionPrefix, onClose: closeMobile }

  return (
    <header className={workspace ? 'fixed inset-x-0 top-0 z-20 w-full border-b border-[var(--ws-border)] bg-surface' : 'fixed inset-x-0 top-0 z-20 w-full border-b border-[var(--ws-border)] bg-surface/92 backdrop-blur-md'}>
      <div className={workspace ? 'flex min-h-14 w-full items-center justify-between gap-3 px-4 sm:px-6' : 'mx-auto flex w-full max-w-[1280px] items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8'}>
        <HomeLink
          prefix={homeSectionPrefix}
          ariaLabel={`CoE-GFS — ${t.university}`}
          onClick={closeMobile}
          className="flex shrink-0 items-center gap-2.5"
        >
          <img src={emblem} alt="" width={500} height={500} className="h-8 w-auto sm:h-[34px]" />
          <span className={workspace ? 'flex items-center gap-2.5 leading-tight max-[359px]:hidden' : 'flex flex-col leading-tight max-[359px]:hidden'}>
            <span className="text-lg font-bold tracking-tight text-brand">CoE-GFS</span>
            <span className={workspace ? 'hidden border-l border-[var(--ws-border)] pl-2.5 text-sm font-medium text-muted lg:block' : 'hidden text-[11px] font-semibold text-muted sm:block'}>{t.university}</span>
          </span>
        </HomeLink>

        {workspace ? <WorkspaceBreadcrumb {...navProps} subLabel={subLabel} subLabelMono={subLabelMono} /> : <EditorialNav {...navProps} items={items} />}

        <div className="flex items-center gap-2">
          <div className="hidden sm:block">
            <LanguageSwitch />
          </div>
          <button
            type="button"
            aria-label={t.theme}
            aria-pressed={dark}
            onClick={onToggleDark}
            className="inline-flex size-9 cursor-pointer items-center justify-center rounded-full text-body transition-colors hover:bg-brand/8"
          >
            <ThemeIcon dark={dark} />
          </button>
          {import.meta.env.DEV && import.meta.env.VITE_DEV_ACCOUNTS === 'true' && <DevAccountSwitcher currentEmail={session?.user.email ?? null} login={login} logout={logout} />}
          <ProfileButton session={session} initializing={initializing} messages={t} onOpen={onOpenSignIn} />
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
