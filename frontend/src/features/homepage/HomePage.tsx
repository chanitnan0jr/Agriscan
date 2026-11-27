import { useEffect, useRef } from 'react'
import { Link } from 'react-router'
import { useLocale } from '../../shared/i18n/locale'
import { ActionLink } from '../../shared/ui/ActionLink'
import laboratoryResearch from './assets/laboratory-research.webp'
import { homeCopy } from './copy'
import { HeroBanner } from './HeroBanner'
import { Highlights } from './Highlights'
import { PartnerNetwork } from './PartnerNetwork'
import { Stories } from './Stories'
import './HomePage.css'

type HomePageProps = {
  onHeroVisibilityChange?: (visible: boolean) => void
  sampleExportPath?: string | undefined
  dashboardPath?: string
}

export function HomePage({ onHeroVisibilityChange, sampleExportPath, dashboardPath }: HomePageProps) {
  const { locale } = useLocale()
  const hero = useRef<HTMLElement>(null)
  const copy = homeCopy[locale]

  useEffect(() => {
    const section = hero.current
    if (!section || !onHeroVisibilityChange) return undefined

    // An edge touching the viewport should not keep the header hidden at #highlights.
    const observer = new IntersectionObserver(([entry]) => {
      if (entry) onHeroVisibilityChange(entry.isIntersecting)
    }, { rootMargin: '-1px 0px 0px' })
    observer.observe(section)
    return () => {
      observer.disconnect()
      onHeroVisibilityChange(false)
    }
  }, [onHeroVisibilityChange])

  return (
    <>
      <HeroBanner copy={copy} ref={hero} />
      {sampleExportPath && (
        <section id="downloads" aria-labelledby="download-title" className="mx-auto flex w-full max-w-[1280px] scroll-mt-28 flex-wrap items-center justify-between gap-4 px-4 py-8 sm:px-6 lg:px-8">
          <h2 id="download-title" className="text-xl font-bold text-editorial">{copy.downloads}</h2>
          <Link to={sampleExportPath} className="inline-flex min-h-11 items-center rounded-full border border-brand/30 px-5 text-sm font-semibold text-brand hover:bg-brand/8">
            {copy.exportSamples}
          </Link>
        </section>
      )}
      <Highlights copy={copy} />
      <Stories copy={copy} locale={locale} />
      <PartnerNetwork copy={copy} locale={locale} />

      <section id="about" aria-labelledby="about-title" className="mx-auto grid max-w-[1280px] scroll-mt-28 items-center gap-8 px-4 py-16 md:py-20 lg:grid-cols-[1.05fr_0.95fr] lg:gap-12 lg:px-8">
        <img src={laboratoryResearch} alt="" width={1024} height={1024} loading="lazy" decoding="async" className="aspect-[4/3] w-full rounded-2xl object-cover shadow-card" />
        <div>
          <p className="home-eyebrow">{copy.about}</p>
          <h2 id="about-title" className="mt-3 text-3xl leading-tight font-bold tracking-tight text-editorial md:text-4xl">{copy.aboutTitle}</h2>
          <p className="mt-5 max-w-xl leading-relaxed">{copy.aboutText}</p>
          <ul className="mt-6 flex flex-wrap gap-4 text-sm font-semibold text-editorial">
            <li className="border-l-2 border-accent pl-3">{copy.secure}</li>
            <li className="border-l-2 border-accent pl-3">{copy.sharedData}</li>
          </ul>
          <div className="mt-7 flex flex-wrap gap-3">
            <ActionLink href="#highlights" variant="outline">{copy.overview} →</ActionLink>
            <ActionLink href="#partners">{copy.partners}</ActionLink>
            {dashboardPath && <Link to={dashboardPath} className="inline-flex min-h-11 items-center rounded-full border border-brand/30 px-5 text-sm font-semibold text-brand hover:bg-brand/8">
              {copy.dashboard}
            </Link>}
          </div>
        </div>
      </section>
    </>
  )
}
