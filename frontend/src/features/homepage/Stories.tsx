import { useState } from 'react'
import type { HomeCopy } from './copy'
import { news, projects, type Story } from './storyData'

function StoryGroup({ id, title, description, entries, funder }: {
  id: string
  title: string
  description: string
  entries: readonly Story[]
  funder: string
}) {
  const [selected, setSelected] = useState<Story | null>(null)

  return (
    <section id={id} className="scroll-mt-28">
      <div className="text-center">
        <h2 className="text-3xl font-bold tracking-tight text-editorial md:text-[2.2rem]">{title}</h2>
        <div aria-hidden="true" className="mx-auto mt-3 h-[3px] w-11 rounded-full bg-story-accent" />
        <p className="mt-4 text-sm text-muted">{description}</p>
      </div>
      <div className="mt-9 grid gap-5 md:grid-cols-3">
        {entries.map((item, index) => {
          const titleId = `${id}-card-${index}`
          return (
            <button
              key={item.title}
              type="button"
              aria-labelledby={titleId}
              aria-expanded={selected === item}
              aria-controls={`${id}-detail`}
              onClick={() => setSelected(selected === item ? null : item)}
              className="home-story overflow-hidden rounded-2xl border border-brand/15 bg-surface text-left shadow-card"
            >
              <img src={item.image} alt="" width={item.width} height={item.height} loading="lazy" className="h-[230px] w-full object-cover" />
              <span className="flex min-h-48 flex-col items-start gap-3 p-5">
                <span className="rounded-full bg-story-accent px-3 py-1 text-xs font-semibold text-[#251607]">{item.date}</span>
                <span id={titleId} className="text-lg leading-snug font-bold text-editorial">{item.title}</span>
                <span className="text-sm leading-relaxed">{item.body}</span>
              </span>
            </button>
          )
        })}
      </div>
      <div id={`${id}-detail`} hidden={!selected} className="mt-6 rounded-2xl border border-brand/15 bg-surface p-6">
        {selected && (
          <>
            <h3 className="text-lg font-bold text-brand">{selected.title}</h3>
            <p className="mt-2">{selected.body}</p>
            {selected.kind === 'project' && <p className="mt-2 text-sm font-semibold">{funder} · {selected.funder}</p>}
          </>
        )}
      </div>
    </section>
  )
}

export function Stories({ copy }: { copy: HomeCopy }) {
  return (
    <div className="border-y border-brand/10 px-4 py-16 md:py-20 lg:px-8">
      <div className="mx-auto max-w-[1280px]">
        <StoryGroup id="news" title={copy.news} description={copy.newsIntro} entries={news} funder={copy.funder} />
        <div className="mt-20 border-t border-brand/10 pt-16">
          <StoryGroup id="projects" title={copy.projects} description={copy.projectsIntro} entries={projects} funder={copy.funder} />
        </div>
      </div>
    </div>
  )
}
