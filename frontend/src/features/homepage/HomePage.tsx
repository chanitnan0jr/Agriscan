import { useEffect, useRef } from 'react'
import { useLocale } from '../../shared/i18n/locale'
import { ActionLink } from '../../shared/ui/ActionLink'
import laboratoryResearch from './assets/laboratory-research.webp'
import { homeCopy } from './copy'
import { HeroBanner } from './HeroBanner'
import { Highlights } from './Highlights'
import { PartnerNetwork } from './PartnerNetwork'
import { Stories } from './Stories'

type HomePageProps = {
  onHeroVisibilityChange?: (visible: boolean) => void
}

export function HomePage({ onHeroVisibilityChange }: HomePageProps) {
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
      <Highlights copy={copy} />
      <Stories copy={copy} />
      <PartnerNetwork copy={copy} />

      <section id="about" className="mx-auto grid max-w-[1280px] scroll-mt-28 items-center gap-10 px-4 py-16 md:py-20 lg:grid-cols-[1.05fr_0.95fr] lg:px-8">
        <img src={laboratoryResearch} alt="" width={1024} height={1024} loading="lazy" className="min-h-80 w-full rounded-2xl object-cover shadow-card" />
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
    </>
  )
}
