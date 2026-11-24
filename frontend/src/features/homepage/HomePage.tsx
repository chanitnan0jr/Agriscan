import { useEffect, useRef, useState } from 'react'
import { SignInDialog } from '../auth/SignInDialog'
import { ActionLink } from '../../shared/ui/ActionLink'
import laboratoryResearch from './assets/laboratory-research.png'
import emblem from './assets/thammasat-emblem.png'
import { homeCopy, type Locale } from './copy'
import { HeroBanner } from './HeroBanner'
import { Highlights } from './Highlights'
import { PartnerNetwork } from './PartnerNetwork'
import { Stories } from './Stories'

function LanguageSwitch({ locale, label, onChange }: { locale: Locale; label: string; onChange: (next: Locale) => void }) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-full border border-brand/20 bg-canvas p-0.5 text-xs font-bold">
      {(['th', 'en'] as const).map((option) => (
        <button key={option} type="button" lang={option} aria-pressed={locale === option} aria-label={option === 'th' ? 'ภาษาไทย' : 'English'} className="min-h-8 cursor-pointer rounded-full px-2 text-brand aria-pressed:bg-brand aria-pressed:text-canvas" onClick={() => onChange(option)}>{option.toUpperCase()}</button>
      ))}
    </div>
  )
}

export function HomePage() {
  const [locale, setLocale] = useState<Locale>('en')
  const [dark, setDark] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [heroVisible, setHeroVisible] = useState(true)
  const hero = useRef<HTMLElement>(null)
  const login = useRef<HTMLDialogElement>(null)
  const copy = homeCopy[locale]
  const navigation = [
    ['main-content', copy.home], ['highlights', copy.overview], ['news', copy.news],
    ['projects', copy.projects], ['partners', copy.partners], ['about', copy.about],
  ]

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  useEffect(() => {
    const section = hero.current
    if (!section) return

    // An edge touching the viewport should not keep the header hidden at #highlights.
    const observer = new IntersectionObserver(([entry]) => {
      setHeroVisible(entry.isIntersecting)
      if (entry.isIntersecting) setMobileOpen(false)
    }, { rootMargin: '-1px 0px 0px' })
    observer.observe(section)
    return () => observer.disconnect()
  }, [])

  return (
    <div className={`min-h-screen bg-canvas text-body${dark ? ' home-dark' : ''}`}>
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:top-0 focus:left-0 focus:z-30 focus:bg-accent focus:p-3 focus:text-brand">{copy.skip}</a>

      <header hidden={heroVisible} className="fixed inset-x-0 top-5 z-20 mx-auto max-w-[1440px] px-4 sm:top-8 sm:px-10 lg:px-12">
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-brand/15 bg-surface/90 px-3 py-3 shadow-header backdrop-blur-xl sm:px-4 lg:px-6 lg:py-4">
          <a href="#main-content" onClick={() => setMobileOpen(false)} className="flex shrink-0 items-center gap-2.5">
            <img src={emblem} alt="" className="h-8 w-auto sm:h-[38px]" />
            <span className="flex flex-col leading-tight">
              <span className="text-lg font-bold tracking-tight text-brand">CoE-GFS</span>
              <span className="hidden text-[11px] font-semibold text-muted sm:block">{copy.university}</span>
            </span>
          </a>
          <nav aria-label={copy.home} className="hidden flex-wrap items-center justify-center gap-4 text-sm font-semibold xl:flex">
            {navigation.map(([id, label], i) => <a key={id} href={`#${id}`} className={i === 0 ? 'text-brand underline decoration-accent decoration-2 underline-offset-6' : 'hover:text-brand'}>{label}</a>)}
          </nav>
          <div className="flex items-center gap-1.5 sm:gap-2">
            <div className="hidden sm:block">
              <LanguageSwitch locale={locale} label={copy.language} onChange={setLocale} />
            </div>
            <button type="button" aria-label={copy.theme} aria-pressed={dark} onClick={() => setDark(!dark)} className="size-9 cursor-pointer rounded-full text-lg text-brand hover:bg-brand/10">{dark ? '☀' : '☾'}</button>
            <button type="button" onClick={() => login.current?.showModal()} className="cursor-pointer rounded-full border border-brand px-2.5 py-2 text-xs font-bold text-brand hover:bg-brand/10 sm:px-4">{locale === 'th' ? 'เข้าสู่ระบบ' : 'Sign in'}</button>
            <button type="button" aria-label={copy.menu} aria-expanded={mobileOpen} aria-controls="homepage-menu" onClick={() => setMobileOpen(!mobileOpen)} className="size-8 cursor-pointer rounded-full text-lg text-brand hover:bg-brand/10 xl:hidden">{mobileOpen ? '×' : '☰'}</button>
          </div>
        </div>
        <nav id="homepage-menu" aria-label={copy.menu} hidden={!mobileOpen} className="mt-2 max-h-[72vh] overflow-auto rounded-2xl border border-brand/10 bg-canvas/95 px-4 py-3 shadow-card backdrop-blur-xl xl:hidden">
          {navigation.map(([id, label]) => <a key={id} href={`#${id}`} onClick={() => setMobileOpen(false)} className="block border-b border-brand/10 py-2.5 text-sm font-semibold text-brand last:border-0">{label}</a>)}
          <div className="mt-3 sm:hidden">
            <LanguageSwitch locale={locale} label={copy.language} onChange={setLocale} />
          </div>
        </nav>
      </header>

      <main id="main-content" tabIndex={-1}>
        <HeroBanner copy={copy} locale={locale} ref={hero} />

        <Highlights copy={copy} />
        <Stories copy={copy} />
        <PartnerNetwork copy={copy} />

        <section id="about" className="mx-auto grid max-w-[1280px] scroll-mt-28 items-center gap-10 px-4 py-16 md:py-20 lg:grid-cols-[1.05fr_0.95fr] lg:px-8">
          <img src={laboratoryResearch} alt="" loading="lazy" className="min-h-80 w-full rounded-2xl object-cover shadow-card" />
          <div>
            <p className="home-eyebrow">{copy.about}</p>
            <h2 className="mt-3 text-3xl leading-tight font-bold tracking-tight text-brand">{copy.aboutTitle}</h2>
            <p className="mt-5 max-w-xl leading-relaxed">{copy.aboutText}</p>
            <ul className="mt-6 flex flex-wrap gap-5 text-sm font-semibold text-editorial">
              <li><span aria-hidden="true" className="mr-2 text-brand">✓</span>{copy.secure}</li>
              <li><span aria-hidden="true" className="mr-2 text-brand">✓</span>{copy.sharedData}</li>
            </ul>
            <div className="mt-7 flex flex-wrap gap-3">
              <ActionLink href="#highlights" variant="outline">{copy.overview} →</ActionLink>
              <ActionLink href="#partners">{copy.partners}</ActionLink>
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-[#7a1f1f] px-6 py-12 text-white lg:px-8">
        <div className="mx-auto max-w-[1280px]">
          <div className="grid gap-10 md:grid-cols-[1.5fr_1fr_1fr]">
            <div>
              <a href="#main-content" className="text-xl font-bold">CoE<span className="text-accent">-</span>GFS</a>
              <p className="mt-4 max-w-sm text-sm leading-6 text-white/90">{copy.footer}</p>
            </div>
            <div>
              <h2 className="text-xs font-bold tracking-widest text-accent uppercase">{copy.platform}</h2>
              <div className="mt-4 grid gap-2 text-sm text-white/85">
                <a href="#main-content" className="hover:text-accent">{copy.home}</a>
                <a href="#highlights" className="hover:text-accent">{copy.overview}</a>
                <a href="#about" className="hover:text-accent">{copy.about}</a>
              </div>
            </div>
            <div>
              <h2 className="text-xs font-bold tracking-widest text-accent uppercase">{copy.research}</h2>
              <div className="mt-4 grid gap-2 text-sm text-white/85">
                <a href="#news" className="hover:text-accent">{copy.news}</a>
                <a href="#projects" className="hover:text-accent">{copy.projects}</a>
                <a href="#partners" className="hover:text-accent">{copy.partners}</a>
              </div>
            </div>
          </div>
          <p className="mt-10 border-t border-white/25 pt-5 text-xs text-white/80">© 2026 CoE-GFS · {copy.university}</p>
        </div>
      </footer>
      <SignInDialog dialog={login} locale={locale} />
    </div>
  )
}
