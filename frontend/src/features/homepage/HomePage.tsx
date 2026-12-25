import { Link } from 'react-router'
import { useLocale } from '../../shared/i18n/locale'
import laboratoryResearch from './assets/laboratory-research.webp'
import { homeCopy } from './copy'
import { HeroBanner } from './HeroBanner'
import { Highlights } from './Highlights'
import { PartnerNetwork } from './PartnerNetwork'
import { Stories } from './Stories'
import './HomePage.css'

const HOME_CTA_BASE = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-md border px-6 py-2.5 text-sm font-semibold transition-colors'
const HOME_CTA_PRIMARY = `${HOME_CTA_BASE} border-brand-surface bg-brand-surface text-white hover:border-brand-hover hover:bg-brand-hover`
const HOME_CTA_OUTLINE = `${HOME_CTA_BASE} border-brand text-brand hover:border-brand-surface hover:bg-brand-surface hover:text-white`

type HomePageProps = {
  dashboardPath?: string | undefined
  samplesPath?: string | undefined
  onOpenSignIn?: (() => void) | undefined
}

export function HomePage({ dashboardPath, samplesPath, onOpenSignIn }: HomePageProps) {
  const { locale } = useLocale()
  const copy = homeCopy[locale]

  return (
    <>
      <HeroBanner copy={copy} dashboardPath={dashboardPath} samplesPath={samplesPath} onOpenSignIn={onOpenSignIn} />
      <Highlights copy={copy} />
      <Stories copy={copy} locale={locale} />
      <PartnerNetwork copy={copy} locale={locale} />

      <section id="about" aria-labelledby="about-title" className="mx-auto grid max-w-[1280px] scroll-mt-24 items-center gap-8 px-4 py-16 md:py-20 lg:grid-cols-[1.05fr_0.95fr] lg:gap-12 lg:px-8">
        <img src={laboratoryResearch} alt="" width={1024} height={1024} loading="lazy" decoding="async" className="aspect-[4/3] w-full rounded-lg border border-[var(--ws-border)] object-cover" />
        <div>
          <p className="home-eyebrow">{copy.about}</p>
          <h2 id="about-title" className="mt-3 text-3xl leading-tight font-bold tracking-tight text-editorial md:text-4xl">{copy.aboutTitle}</h2>
          <p className="mt-5 max-w-xl leading-relaxed">{copy.aboutText}</p>
          <ul className="mt-6 flex flex-wrap gap-4 text-sm font-semibold text-editorial">
            <li className="border-l-2 border-accent pl-3">{copy.secure}</li>
            <li className="border-l-2 border-accent pl-3">{copy.sharedData}</li>
          </ul>
          <div className="mt-7 flex flex-wrap gap-3">
            <a href="#highlights" className={HOME_CTA_OUTLINE}>{copy.overview} →</a>
            <a href="#partners" className={HOME_CTA_PRIMARY}>{copy.partners}</a>
            {dashboardPath && <Link to={dashboardPath} className="inline-flex min-h-11 items-center rounded-md border border-[var(--ws-border-strong)] bg-surface px-5 text-sm font-semibold text-brand hover:bg-[var(--ws-surface-subtle)]">
              {copy.dashboard}
            </Link>}
          </div>
        </div>
      </section>
    </>
  )
}
