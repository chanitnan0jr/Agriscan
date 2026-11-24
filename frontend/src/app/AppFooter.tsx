import { appCopy, useLocale, type AppMessages } from '../shared/i18n/locale'

const FOOTER_COLUMNS = [
  {
    titleKey: 'platform',
    links: [
      { href: '#main-content', labelKey: 'home' },
      { href: '#highlights', labelKey: 'overview' },
      { href: '#about', labelKey: 'about' },
    ],
  },
  {
    titleKey: 'research',
    links: [
      { href: '#news', labelKey: 'news' },
      { href: '#projects', labelKey: 'projects' },
      { href: '#partners', labelKey: 'partners' },
    ],
  },
] as const satisfies readonly {
  readonly titleKey: keyof AppMessages
  readonly links: readonly { readonly href: string; readonly labelKey: keyof AppMessages }[]
}[]

export function AppFooter() {
  const { locale } = useLocale()
  const t = appCopy[locale]

  return (
    <footer className="bg-brand-surface px-6 py-12 text-white lg:px-8">
      <div className="mx-auto max-w-[1280px]">
        <div className="grid gap-10 md:grid-cols-[1.5fr_1fr_1fr]">
          <div>
            <a href="#main-content" className="text-xl font-bold">
              CoE<span className="text-accent">-</span>GFS
            </a>
            <p className="mt-4 max-w-sm text-sm leading-6 text-white/90">{t.footerTagline}</p>
          </div>
          {FOOTER_COLUMNS.map(({ titleKey, links }) => (
            <div key={titleKey}>
              <h2 className="text-xs font-bold tracking-widest text-accent uppercase">{t[titleKey]}</h2>
              <div className="mt-4 grid gap-2 text-sm text-white/85">
                {links.map(({ href, labelKey }) => (
                  <a key={href} href={href} className="hover:text-accent">
                    {t[labelKey]}
                  </a>
                ))}
              </div>
            </div>
          ))}
        </div>
        <p className="mt-10 border-t border-white/25 pt-5 text-xs text-white/80">
          © 2026 CoE-GFS · {t.university}
        </p>
      </div>
    </footer>
  )
}
