import { appCopy, useLocale } from '../shared/i18n/locale'

export function AppFooter() {
  const { locale } = useLocale()
  const t = appCopy[locale]
  const columns = [
    {
      title: t.platform,
      links: [
        { href: '#main-content', label: t.home },
        { href: '#highlights', label: t.overview },
        { href: '#about', label: t.about },
      ],
    },
    {
      title: t.research,
      links: [
        { href: '#news', label: t.news },
        { href: '#projects', label: t.projects },
        { href: '#partners', label: t.partners },
      ],
    },
  ] as const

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
          {columns.map(({ title, links }) => (
            <div key={title}>
              <h2 className="text-xs font-bold tracking-widest text-accent uppercase">{title}</h2>
              <div className="mt-4 grid gap-2 text-sm text-white/85">
                {links.map(({ href, label }) => (
                  <a key={href} href={href} className="hover:text-accent">
                    {label}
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
