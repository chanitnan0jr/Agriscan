import { Link } from 'react-router'
import riceFieldSampling from './assets/rice-field-sampling.webp'
import type { HomeCopy } from './copy'
import './HeroBanner.css'

type HeroBannerProps = {
  copy: HomeCopy
  dashboardPath?: string | undefined
  samplesPath?: string | undefined
  onOpenSignIn?: (() => void) | undefined
}

const STEP_INDICES = [0, 1, 2] as const
const STEP_PATHS = ['/samples', '/samples', '/dashboard'] as const

function SecondaryCta({ copy, samplesPath, onOpenSignIn }: {
  copy: HomeCopy; samplesPath?: string | undefined; onOpenSignIn?: (() => void) | undefined
}) {
  if (samplesPath) {
    return (
      <Link to={samplesPath} className="home-hero-ghost inline-flex min-h-11 items-center justify-center rounded-md border px-5 text-sm font-semibold">
        {copy.openWorkspace}
      </Link>
    )
  }
  if (onOpenSignIn) {
    return (
      <button type="button" onClick={onOpenSignIn} className="home-hero-ghost inline-flex min-h-11 cursor-pointer items-center justify-center rounded-md border px-5 text-sm font-semibold">
        {copy.researcherSignIn}
      </button>
    )
  }
  return null
}

export function HeroBanner({ copy, dashboardPath = '/dashboard', samplesPath, onOpenSignIn }: HeroBannerProps) {
  const workflowTargets = [STEP_PATHS[0], STEP_PATHS[1], dashboardPath] as const

  return (
    <section
      aria-labelledby="home-title"
      className="home-hero relative isolate flex w-full flex-col overflow-hidden px-5 pt-24 pb-10 text-white sm:px-8 sm:pt-28 sm:pb-14 lg:px-10"
    >
      <img
        src={riceFieldSampling}
        alt={copy.heroImageAlt}
        width={1440}
        height={1080}
        fetchPriority="high"
        className="home-hero-image absolute inset-0 -z-20 h-full w-full object-cover"
      />
      <div className="mx-auto grid w-full max-w-[1280px] flex-1 content-center items-center gap-8 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,0.9fr)] lg:gap-12">
        <div className="home-hero-copy">
          <p className="home-hero-eyebrow mb-3 text-xs font-semibold tracking-[0.10em] uppercase">{copy.heroEyebrow}</p>
          <h1 id="home-title" className="home-hero-title">
            <span className="block">{copy.heroTitle[0]}</span>{' '}
            <span className="block">{copy.heroTitle[1]}</span>
          </h1>
          <p className="mt-5 max-w-[44ch] text-base leading-relaxed text-white/90 sm:text-lg">
            {copy.intro}
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Link to={dashboardPath} className="home-hero-primary inline-flex min-h-11 items-center justify-center gap-2 rounded-md border px-5 text-sm font-semibold">
              {copy.exploreDashboard} <span aria-hidden="true">→</span>
            </Link>
            <SecondaryCta copy={copy} samplesPath={samplesPath} onOpenSignIn={onOpenSignIn} />
            <a href="#highlights" className="inline-flex min-h-11 items-center gap-1.5 rounded-sm px-1 text-sm font-semibold underline decoration-white/45 underline-offset-4 hover:decoration-accent">
              {copy.discover} <span aria-hidden="true">↓</span>
            </a>
          </div>
        </div>

        <div className="home-hero-workflow w-full max-w-[26rem] overflow-hidden rounded-xl border border-[var(--ws-border)] bg-surface text-body shadow-modal lg:justify-self-end">
          <div className="border-b border-[var(--ws-border)] px-5 pt-4 pb-3.5">
            <p className="text-[11px] font-bold tracking-[0.10em] text-brand uppercase">AgriScan Pro</p>
            <h2 className="mt-1 text-xl font-semibold tracking-tight text-body">
              {copy.heroWorkflow.title}
            </h2>
          </div>
          <ol className="divide-y divide-[var(--ws-border)]">
            {STEP_INDICES.map((index) => {
              const { title, detail } = copy.heroWorkflow.steps[index]
              return (
                <li key={title}>
                  <Link
                    to={workflowTargets[index]}
                    className="home-hero-step grid grid-cols-[2.125rem_minmax(0,1fr)_1rem] items-center gap-3 px-5 py-3.5 transition-colors hover:bg-[var(--ws-surface-subtle)]"
                  >
                    <span aria-hidden="true" className="grid aspect-square place-items-center rounded-md bg-accent/25 font-mono text-xs font-semibold tabular-nums text-brand">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-body">{title}</span>
                      <span className="mt-0.5 block text-xs leading-snug text-muted">{detail}</span>
                    </span>
                    <span aria-hidden="true" className="text-muted">→</span>
                  </Link>
                </li>
              )
            })}
          </ol>
        </div>
      </div>
    </section>
  )
}
