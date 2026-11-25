import { useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink } from 'react-router'
import { useAuth } from '../features/auth/auth'
import emblem from '../shared/assets/thammasat-emblem.webp'
import { appCopy, useLocale, type AppMessages } from '../shared/i18n/locale'
import { LanguageSwitch } from '../shared/ui/LanguageSwitch'

type AppHeaderProps = {
  showSamples?: boolean
  homeSectionPrefix?: string
  dark: boolean
  onToggleDark: () => void
  onOpenSignIn: () => void
}

const NAV_LINKS = [
  { href: '#main-content', key: 'home' },
  { href: '#highlights', key: 'overview' },
  { href: '#news', key: 'news' },
  { href: '#projects', key: 'projects' },
  { href: '#partners', key: 'partners' },
  { href: '#about', key: 'about' },
] as const satisfies readonly { readonly href: string; readonly key: keyof AppMessages }[]

const VALID_HASHES = new Set<string>(NAV_LINKS.map((item) => item.href))

function readActiveHash(): string {
  const hash = window.location.hash
  return VALID_HASHES.has(hash) ? hash : '#main-content'
}

function HeaderSectionLink({
  prefix,
  href,
  ariaLabel,
  ariaCurrent,
  className,
  onClick,
  children,
}: {
  prefix: string
  href: string
  ariaLabel?: string
  ariaCurrent?: 'page' | undefined
  className: string
  onClick: () => void
  children: ReactNode
}) {
  if (prefix) {
    return (
      <Link to={prefix + href} aria-label={ariaLabel} aria-current={ariaCurrent} onClick={onClick} className={className}>
        {children}
      </Link>
    )
  }
  return (
    <a href={href} aria-label={ariaLabel} aria-current={ariaCurrent} onClick={onClick} className={className}>
      {children}
    </a>
  )
}

function MobileNav({
  open,
  activeHash,
  messages,
  showSamples,
  homeSectionPrefix,
  onSelect,
}: {
  open: boolean
  activeHash: string
  messages: AppMessages
  showSamples: boolean
  homeSectionPrefix: string
  onSelect: (href: string) => void
}) {
  return (
    <nav
      id="app-menu"
      aria-label={messages.menu}
      hidden={!open}
      className="mt-2 max-h-[72vh] overflow-auto rounded-2xl border border-brand/10 bg-canvas/95 px-4 py-3 shadow-card backdrop-blur-xl xl:hidden"
    >
      {NAV_LINKS.map(({ href, key }) => (
        <HeaderSectionLink
          key={href}
          prefix={homeSectionPrefix}
          href={href}
          ariaCurrent={!homeSectionPrefix && activeHash === href ? 'page' : undefined}
          onClick={() => onSelect(href)}
          className="block border-b border-brand/10 py-2.5 text-sm font-semibold text-brand last:border-0"
        >
          {messages[key]}
        </HeaderSectionLink>
      ))}
      {showSamples && (
        <NavLink to="/samples" onClick={() => onSelect('/samples')} className="block py-2.5 text-sm font-bold text-brand aria-[current=page]:underline">
          {messages.samples}
        </NavLink>
      )}
      <div className="mt-3 sm:hidden">
        <LanguageSwitch />
      </div>
    </nav>
  )
}

export function AppHeader({ dark, onToggleDark, onOpenSignIn, showSamples = false, homeSectionPrefix = '' }: AppHeaderProps) {
  const { locale } = useLocale()
  const { session, initializing } = useAuth()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [activeHash, setActiveHash] = useState<string>(readActiveHash)
  const t = appCopy[locale]

  useEffect(() => {
    const syncHash = () => setActiveHash(readActiveHash())
    window.addEventListener('hashchange', syncHash)
    return () => window.removeEventListener('hashchange', syncHash)
  }, [])

  function selectNav(href: string) {
    setActiveHash(href)
    setMobileOpen(false)
  }

  return (
    <header className="fixed inset-x-0 top-5 z-20 mx-auto max-w-[1440px] px-4 sm:top-8 sm:px-10 lg:px-12">
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-brand/15 bg-surface/90 px-3 py-3 shadow-header backdrop-blur-xl sm:px-4 lg:px-6 lg:py-4">
        <HeaderSectionLink
          prefix={homeSectionPrefix}
          href="#main-content"
          ariaLabel={`CoE-GFS — ${t.university}`}
          onClick={() => selectNav('#main-content')}
          className="flex shrink-0 items-center gap-2.5"
        >
          <img src={emblem} alt="" width={500} height={500} className="h-8 w-auto sm:h-[38px]" />
          <span className="flex flex-col leading-tight">
            <span className="text-lg font-bold tracking-tight text-brand">CoE-GFS</span>
            <span className="hidden text-[11px] font-semibold text-muted sm:block">{t.university}</span>
          </span>
        </HeaderSectionLink>
        <nav aria-label={t.mainNav} className="hidden flex-wrap items-center justify-center gap-4 text-sm font-semibold xl:flex">
          {NAV_LINKS.map(({ href, key }) => {
            const active = !homeSectionPrefix && activeHash === href
            return (
              <HeaderSectionLink
                key={href}
                prefix={homeSectionPrefix}
                href={href}
                ariaCurrent={active ? 'page' : undefined}
                onClick={() => setActiveHash(href)}
                className={active ? 'text-brand underline decoration-accent decoration-2 underline-offset-6' : 'hover:text-brand'}
              >
                {t[key]}
              </HeaderSectionLink>
            )
          })}
          {showSamples && (
            <NavLink to="/samples" className="text-sm font-bold text-brand underline-offset-4 aria-[current=page]:underline">
              {t.samples}
            </NavLink>
          )}
        </nav>
        <div className="flex items-center gap-1.5 sm:gap-2">
          <div className="hidden sm:block">
            <LanguageSwitch />
          </div>
          <button
            type="button"
            aria-label={t.theme}
            aria-pressed={dark}
            onClick={onToggleDark}
            className="size-9 cursor-pointer rounded-full text-lg text-brand hover:bg-brand/10"
          >
            {dark ? '☀' : '☾'}
          </button>
          <button
            type="button"
            disabled={initializing}
            aria-busy={initializing}
            onClick={onOpenSignIn}
            className="cursor-pointer rounded-full border border-brand px-2.5 py-2 text-xs font-bold text-brand hover:bg-brand/10 disabled:cursor-wait disabled:opacity-60 sm:px-4"
          >
            {session ? session.user.name : t.signIn}
          </button>
          <button
            type="button"
            aria-label={t.menu}
            aria-expanded={mobileOpen}
            aria-controls="app-menu"
            onClick={() => setMobileOpen((open) => !open)}
            className="size-8 cursor-pointer rounded-full text-lg text-brand hover:bg-brand/10 xl:hidden"
          >
            {mobileOpen ? '×' : '☰'}
          </button>
        </div>
      </div>
      <MobileNav open={mobileOpen} activeHash={activeHash} messages={t} showSamples={showSamples} homeSectionPrefix={homeSectionPrefix} onSelect={selectNav} />
    </header>
  )
}
