import type { HomeCopy } from './copy'

const metrics = ['18', '3', '11', '3', '20+'] as const
const icons = [
  'M9 3h6m-5 0v7l-5 8a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-8V3M8 15h8',
  'M3 3v18h18M8 16v-4m5 4V7m5 9v-7',
  'M20 4c-9 0-15 4-15 10a5 5 0 0 0 5 5c6 0 10-6 10-15ZM4 20l9-9',
] as const
const featureIndices = [0, 1, 2] as const
const metricIndices = [0, 1, 2, 3, 4] as const

export function Highlights({ copy }: { copy: HomeCopy }) {
  return (
    <section id="highlights" className="home-hub px-4 pt-28 pb-20 md:pb-24 lg:px-8">
      <div className="mx-auto max-w-[1280px]">
        <div className="text-center">
          <p className="home-eyebrow">{copy.highlightsEyebrow}</p>
          <h2 className="home-hub-title mt-4">{copy.highlights}</h2>
        </div>
        <div className="home-feature-grid mt-14 grid divide-y divide-brand/15 border-y border-brand/15 md:grid-cols-3 md:divide-x md:divide-y-0">
          {featureIndices.map((i) => {
            const { title, text } = copy.features[i]
            return (
              <article key={title} className="home-feature px-0 py-7 md:min-h-56 md:px-6 md:first:pl-0">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold text-muted" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
                  <span className="home-feature-icon flex size-11 items-center justify-center rounded-xl border border-brand/15 bg-brand/8 text-brand">
                    <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[i]} /></svg>
                  </span>
                </div>
                <h3 className="mt-7 text-lg font-bold text-editorial">{title}</h3>
                <p className="mt-2 max-w-xs text-sm leading-relaxed">{text}</p>
              </article>
            )
          })}
        </div>
        <section className="home-metrics mt-12 overflow-hidden rounded-[1.1rem] border-t-[3px] border-accent px-5 pt-5 text-white">
          <h3 className="flex items-center gap-3 text-xs font-bold tracking-widest text-white/80 uppercase after:h-px after:flex-1 after:bg-white/20">{copy.metrics}</h3>
          <dl className="grid grid-cols-2 divide-white/20 sm:grid-cols-3 lg:grid-cols-5 lg:divide-x">
            {metricIndices.map((i) => (
              <div key={copy.statLabels[i]} className="flex flex-col items-center gap-2 px-2 py-6 text-center max-sm:last:col-span-2">
                <dt className="order-last text-xs text-white/85">{copy.statLabels[i]}</dt>
                <dd className="text-4xl font-extrabold tracking-tighter text-accent md:text-5xl">{metrics[i]}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </section>
  )
}
