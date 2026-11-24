import { useState } from 'react'
import type { HomeCopy } from './copy'
import { institutionMapsQuery, isPartnerCountry, partnerByCountry, partners, type PartnerCountry } from './partners'

export function PartnerNetwork({ copy }: { copy: HomeCopy }) {
  const [expanded, setExpanded] = useState(false)
  const [country, setCountry] = useState<PartnerCountry>('Thailand')
  const location = partnerByCountry[country]
  const bounds = [location.lng - 4, location.lat - 3, location.lng + 4, location.lat + 3].join(',')
  const mapQuery = new URLSearchParams({ bbox: bounds, layer: 'mapnik', marker: `${location.lat},${location.lng}` })

  return (
    <section id="partners" className="scroll-mt-28 border-b border-brand/10 py-16">
      <div className="mx-auto max-w-[1280px] px-4 text-center lg:px-8">
        <p className="home-eyebrow">{copy.partners}</p>
        <h2 className="mt-3 text-2xl font-bold text-brand md:text-[2rem]">{copy.partnersTitle}</h2>
        <p className="mt-3 text-sm">{copy.partnersIntro}</p>
      </div>
      <div className="home-marquee group relative mt-10 overflow-hidden border-y border-brand/10 py-7">
        <div className="home-marquee-track flex w-max gap-12 motion-reduce:animate-none">
          {[0, 1].map((duplicate) => (
            <div key={duplicate} aria-hidden={duplicate === 1} className="flex gap-12">
              {partners.map(({ flag, country: name, institutions }) => (
                <article key={name} className="w-[230px] shrink-0">
                  <span aria-hidden="true">{flag}</span>
                  <h3 className="mt-2 text-sm font-bold text-brand">{name}</h3>
                  <p className="line-clamp-2 text-xs leading-relaxed text-muted">{institutions.join(' · ')}</p>
                </article>
              ))}
            </div>
          ))}
        </div>
      </div>

      <div className="mx-auto mt-8 max-w-[1280px] px-4 text-center lg:px-8">
        <button type="button" className="min-h-12 cursor-pointer rounded-full border border-brand/40 bg-surface px-7 text-sm font-bold text-brand hover:border-brand" aria-expanded={expanded} aria-controls="partner-directory" onClick={() => setExpanded(!expanded)}>
          {expanded ? copy.hidePartners : copy.showPartners}
        </button>
        <div id="partner-directory" hidden={!expanded} className="mt-6">
          {expanded && (
            <>
              <label className="flex flex-wrap items-center justify-center gap-3 text-sm text-muted">
                {copy.findPartner}
                <select
                  value={country}
                  onChange={(event) => {
                    if (isPartnerCountry(event.target.value)) setCountry(event.target.value)
                  }}
                  className="rounded-lg border border-brand/20 bg-surface px-3 py-2 text-brand"
                >
                  {partners.map(({ country: name }) => <option key={name} value={name}>{name}</option>)}
                </select>
              </label>
              <iframe title={copy.partnerMap} loading="lazy" sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer" src={`https://www.openstreetmap.org/export/embed.html?${mapQuery}`} className="mt-4 h-[440px] w-full rounded-2xl border border-brand/15 bg-surface shadow-card" />
              <ul className="mt-6 grid text-left sm:grid-cols-2 lg:grid-cols-3">
                {partners.map(({ flag, country: name, institutions }) => (
                  <li key={name} className="flex gap-3 border-b border-brand/10 py-4 sm:pr-8">
                    <span aria-hidden="true">{flag}</span>
                    <div>
                      <button type="button" onClick={() => setCountry(name)} aria-pressed={country === name} className="cursor-pointer text-sm font-bold text-brand hover:underline">{name}</button>
                      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-muted">
                        {institutions.map((institution) => (
                          <li key={institution}><a className="hover:underline" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(institutionMapsQuery(institution, name))}`} target="_blank" rel="noopener noreferrer">{institution}</a></li>
                        ))}
                      </ul>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
    </section>
  )
}
