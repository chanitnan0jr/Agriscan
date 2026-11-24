import type { Ref } from 'react'
import { ActionLink } from '../../shared/ui/ActionLink'
import riceFieldSampling from './assets/rice-field-sampling.webp'
import emblem from './assets/thammasat-emblem.png'
import type { HomeCopy, Locale } from './copy'
import './HeroBanner.css'

export function HeroBanner({ copy, locale, ref }: { copy: HomeCopy; locale: Locale; ref: Ref<HTMLElement> }) {
  return (
    <section
      ref={ref}
      aria-labelledby="home-title"
      lang={locale}
      className="home-hero relative isolate flex w-full flex-col overflow-hidden px-5 pt-7 pb-8 text-white sm:px-10 sm:pt-9 sm:pb-12 lg:px-12 xl:px-16"
    >
      <img
        src={riceFieldSampling}
        alt={copy.heroImageAlt}
        width={1440}
        height={1080}
        fetchPriority="high"
        className="home-hero-image absolute inset-0 -z-20 h-full w-full object-cover"
      />
      <div className="mx-auto flex w-full max-w-[1440px] items-center gap-3">
        <img src={emblem} alt="" className="size-12 object-contain sm:size-14" />
        <div className="border-l border-white/40 pl-3 sm:pl-4">
          <p className="text-lg font-bold leading-tight sm:text-xl">CoE-GFS</p>
          <p className="mt-0.5 text-xs text-white/90 sm:text-sm">{copy.university}</p>
        </div>
      </div>

      <div className="mx-auto grid w-full max-w-[1440px] flex-1 content-center items-center gap-8 pt-14 sm:pt-16 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] lg:gap-14">
        <div className="home-hero-copy">
          <h1 id="home-title" className="home-hero-title">
            <span className="block">{copy.heroTitle[0]}</span>{' '}
            <span className="block">{copy.heroTitle[1]}</span>
          </h1>
          <p className="mt-5 max-w-[41ch] text-base leading-relaxed text-white/95 sm:mt-6 sm:text-xl">
            {copy.intro}
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 sm:mt-8">
            <ActionLink href="#about" className="home-hero-primary">
              {copy.explore} <span aria-hidden="true">→</span>
            </ActionLink>
            <a href="#highlights" className="inline-flex min-h-11 items-center gap-1.5 rounded-sm text-sm font-semibold underline decoration-white/50 underline-offset-4 hover:decoration-accent">
              {copy.discover} <span aria-hidden="true">↓</span>
            </a>
          </div>
        </div>

        <div className="home-hero-workflow w-full max-w-[32rem] rounded-3xl bg-canvas p-5 text-body shadow-modal sm:p-8 lg:justify-self-end">
          <p className="text-xs font-bold tracking-[0.14em] text-brand uppercase">AgriScan Pro</p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-brand sm:text-3xl">
            {copy.heroWorkflow.title}
          </h2>
          <ol role="list" className="mt-4 divide-y divide-brand/15">
            {copy.heroWorkflow.steps.map(({ title, detail }, index) => (
              <li key={title} className="grid grid-cols-[2.25rem_minmax(0,1fr)] items-start gap-3 py-3 last:pb-0 sm:grid-cols-[2.75rem_minmax(0,1fr)] sm:gap-4 sm:py-4">
                <span aria-hidden="true" className="grid aspect-square place-items-center rounded-lg bg-accent/40 text-sm font-bold tabular-nums text-brand">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <div>
                  <p className="font-semibold text-brand">{title}</p>
                  <p className="mt-0.5 text-sm leading-snug">{detail}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  )
}
