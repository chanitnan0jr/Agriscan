import { useEffect, useState } from 'react'
import { useAuth } from '../features/auth/auth'
import emblem from '../shared/assets/thammasat-emblem.png'
import { appCopy, useLocale } from '../shared/i18n/locale'
import { LanguageSwitch } from '../shared/ui/LanguageSwitch'

type AppHeaderProps = {
  dark: boolean
  onToggleDark: () => void
  onOpenSignIn: () => void
}

const VALID_HASHES = new Set(['#main-content', '#highlights', '#news', '#projects', '#partners', '#about'])

function readActiveHash(): string {
  const hash = window.location.hash
  return VALID_HASHES.has(hash) ? hash : '#main-content'
}

export function AppHeader({ dark, onToggleDark, onOpenSignIn }: AppHeaderProps) {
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

  const navItems: readonly { readonly href: string; readonly label: string }[] = [
    { href: '#main-content', label: t.home },
    { href: '#highlights', label: t.overview },
    { href: '#news', label: t.news },
    { href: '#projects', label: t.projects },
    { href: '#partners', label: t.partners },
    { href: '#about', label: t.about },
  ]

  return (
    <header className="fixed inset-x-0 top-5 z-20 mx-auto max-w-[1440px] px-4 sm:top-8 sm:px-10 lg:px-12">
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-brand/15 bg-surface/90 px-3 py-3 shadow-header backdrop-blur-xl sm:px-4 lg:px-6 lg:py-4">
        <a
          href="#main-content"
          aria-label={`CoE-GFS — ${t.university}`}
          onClick={() => {
            setActiveHash('#main-content')
            setMobileOpen(false)
          }}
          className="flex shrink-0 items-center gap-2.5"
        >
          <img src={emblem} alt="" width={500} height={500} className="h-8 w-auto sm:h-[38px]" />
          <span className="flex flex-col leading-tight">
            <span className="text-lg font-bold tracking-tight text-brand">CoE-GFS</span>
            <span className="hidden text-[11px] font-semibold text-muted sm:block">{t.university}</span>
          </span>
        </a>
        <nav aria-label={t.mainNav} className="hidden flex-wrap items-center justify-center gap-4 text-sm font-semibold xl:flex">
          {navItems.map(({ href, label }) => {
            const active = activeHash === href
            return (
              <a
                key={href}
                href={href}
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveHash(href)}
                className={active ? 'text-brand underline decoration-accent decoration-2 underline-offset-6' : 'hover:text-brand'}
              >
                {label}
              </a>
            )
          })}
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
      <nav
        id="app-menu"
        aria-label={t.menu}
        hidden={!mobileOpen}
        className="mt-2 max-h-[72vh] overflow-auto rounded-2xl border border-brand/10 bg-canvas/95 px-4 py-3 shadow-card backdrop-blur-xl xl:hidden"
      >
        {navItems.map(({ href, label }) => (
          <a
            key={href}
            href={href}
            onClick={() => {
              setActiveHash(href)
              setMobileOpen(false)
            }}
            className="block border-b border-brand/10 py-2.5 text-sm font-semibold text-brand last:border-0"
          >
            {label}
          </a>
        ))}
        <div className="mt-3 sm:hidden">
          <LanguageSwitch />
        </div>
      </nav>
    </header>
  )
}
