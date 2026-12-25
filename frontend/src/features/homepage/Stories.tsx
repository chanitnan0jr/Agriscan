import type { Locale } from '../../shared/i18n/locale'
import type { HomeCopy } from './copy'
import { news, projects, type Story } from './storyData'

function StoryCard({ item, locale, funder }: { item: Story; locale: Locale; funder: string }) {
  const { date, title, body } = item.copy[locale]

  return (
    <article className="overflow-hidden rounded-lg border border-[var(--ws-border)] bg-surface">
      <img
        src={item.image}
        alt=""
        width={item.width}
        height={item.height}
        loading="lazy"
        decoding="async"
        className="aspect-[16/10] w-full border-b border-[var(--ws-border)] object-cover"
      />
      <div className="flex flex-col items-start gap-2.5 p-5">
        <p className="rounded-sm bg-story-accent/20 px-2.5 py-0.5 text-xs font-semibold text-editorial">{date}</p>
        <h3 className="text-base leading-snug font-semibold text-editorial">{title}</h3>
        <p className="text-sm leading-relaxed text-muted">{body}</p>
        {item.kind === 'project' && <p className="text-xs font-semibold text-muted">{funder} · {item.funder}</p>}
      </div>
    </article>
  )
}

function StoryGroup({ id, title, description, entries, locale, funder }: {
  id: string
  title: string
  description: string
  entries: readonly Story[]
  locale: Locale
  funder: string
}) {
  const headingId = `${id}-title`

  return (
    <section id={id} aria-labelledby={headingId} className="scroll-mt-28">
      <div className="mx-auto max-w-2xl text-center">
        <h2 id={headingId} className="text-3xl font-bold tracking-tight text-editorial md:text-[2.2rem]">{title}</h2>
        <div aria-hidden="true" className="mx-auto mt-3 h-[3px] w-11 rounded-full bg-story-accent" />
        <p className="mt-4 text-sm leading-relaxed text-muted">{description}</p>
      </div>
      <div className="mt-9 grid gap-5 md:grid-cols-3">
        {entries.map((item) => <StoryCard key={item.copy.en.title} item={item} locale={locale} funder={funder} />)}
      </div>
    </section>
  )
}

export function Stories({ copy, locale }: { copy: HomeCopy; locale: Locale }) {
  return (
    <div className="border-y border-[var(--ws-border)] bg-[var(--ws-surface-subtle)]/60 px-4 py-16 md:py-20 lg:px-8">
      <div className="mx-auto max-w-[1280px]">
        <StoryGroup id="news" title={copy.news} description={copy.newsIntro} entries={news} locale={locale} funder={copy.funder} />
        <div className="mt-16 border-t border-brand/10 pt-16 md:mt-20">
          <StoryGroup id="projects" title={copy.projects} description={copy.projectsIntro} entries={projects} locale={locale} funder={copy.funder} />
        </div>
      </div>
    </div>
  )
}
