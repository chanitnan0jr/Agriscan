import { useState } from 'react'
import type { Locale } from '../../shared/i18n/locale'
import type { HomeCopy } from './copy'
import { institutionMapsQuery, isPartnerCountry, partnerMapUrl, partners, type PartnerCountry } from './partners'

type Partner = (typeof partners)[number]

function PartnerCountries({ label, locale, onSelectCountry }: {
  label: string
  locale: Locale
  onSelectCountry: (country: PartnerCountry) => void
}) {
  return (
    <section aria-label={label} className="mt-10 overflow-x-auto border-y border-brand/10">
      <ul className="mx-auto flex w-max min-w-full max-w-none divide-x divide-brand/10">
        {partners.map(({ flag, country, thaiName, institutions }) => (
          <li key={country} className="w-64 shrink-0 px-6 py-5">
            <span aria-hidden="true" className="mr-2 text-xl">{flag}</span>
            <button
              type="button"
              aria-controls="partner-directory"
              onClick={() => onSelectCountry(country)}
              className="min-h-11 cursor-pointer rounded-sm text-sm font-bold text-brand hover:underline"
            >
              {locale === 'th' ? thaiName : country}
            </button>
            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted">{institutions.join(' · ')}</p>
          </li>
        ))}
      </ul>
    </section>
  )
}

function PartnerInstitution({ name, country }: { name: string; country: PartnerCountry }) {
  const query = encodeURIComponent(institutionMapsQuery(name, country))

  return (
    <li>
      <a className="underline-offset-2 hover:underline focus-visible:underline" href={`https://www.google.com/maps/search/?api=1&query=${query}`} target="_blank" rel="noopener noreferrer">
        {name}
      </a>
    </li>
  )
}

function PartnerDirectoryEntry({ partner, locale, selected, onSelectCountry }: {
  partner: Partner
  locale: Locale
  selected: boolean
  onSelectCountry: (country: PartnerCountry) => void
}) {
  const { country, thaiName, flag, institutions } = partner

  return (
    <li className="rounded-xl border border-brand/15 bg-surface p-4 text-left">
      <button type="button" onClick={() => onSelectCountry(country)} aria-pressed={selected} className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm font-bold text-brand hover:underline">
        <span aria-hidden="true">{flag}</span>
        {locale === 'th' ? thaiName : country}
      </button>
      <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-muted">
        {institutions.map((name) => <PartnerInstitution key={name} name={name} country={country} />)}
      </ul>
    </li>
  )
}

function PartnerDirectory({ country, copy, locale, onSelectCountry }: {
  country: PartnerCountry
  copy: HomeCopy
  locale: Locale
  onSelectCountry: (next: PartnerCountry) => void
}) {
  return (
    <>
      <label className="flex flex-wrap items-center justify-center gap-3 text-sm text-muted">
        {copy.findPartner}
        <select
          value={country}
          onChange={(event) => {
            if (isPartnerCountry(event.target.value)) onSelectCountry(event.target.value)
          }}
          className="min-h-11 max-w-full rounded-lg border border-brand/30 bg-surface px-3 text-brand"
        >
          {partners.map(({ country: name, thaiName }) => <option key={name} value={name}>{locale === 'th' ? thaiName : name}</option>)}
        </select>
      </label>
      <iframe
        title={copy.partnerMap}
        loading="lazy"
        sandbox="allow-scripts allow-same-origin"
        referrerPolicy="no-referrer"
        src={partnerMapUrl(country)}
        className="mt-4 h-72 w-full rounded-2xl border border-brand/15 bg-surface shadow-card md:h-[440px]"
      />
      <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {partners.map((partner) => (
          <PartnerDirectoryEntry key={partner.country} partner={partner} locale={locale} selected={country === partner.country} onSelectCountry={onSelectCountry} />
        ))}
      </ul>
    </>
  )
}

export function PartnerNetwork({ copy, locale }: { copy: HomeCopy; locale: Locale }) {
  const [expanded, setExpanded] = useState(false)
  const [country, setCountry] = useState<PartnerCountry>('Thailand')

  function openCountry(next: PartnerCountry) {
    setCountry(next)
    setExpanded(true)
  }

  return (
    <section id="partners" aria-labelledby="partners-title" className="scroll-mt-28 border-b border-brand/10 py-16 md:py-20">
      <div className="mx-auto max-w-2xl px-4 text-center">
        <p className="home-eyebrow">{copy.partners}</p>
        <h2 id="partners-title" className="mt-3 text-2xl font-bold text-brand md:text-[2rem]">{copy.partnersTitle}</h2>
        <p className="mt-3 text-sm leading-relaxed">{copy.partnersIntro}</p>
      </div>
      <PartnerCountries label={copy.partnerCountries} locale={locale} onSelectCountry={openCountry} />
      <div className="mx-auto mt-8 max-w-[1280px] px-4 text-center lg:px-8">
        <button
          type="button"
          className="min-h-12 cursor-pointer rounded-full border border-brand/40 bg-surface px-7 text-sm font-bold text-brand hover:border-brand"
          aria-expanded={expanded}
          aria-controls="partner-directory"
          onClick={() => setExpanded((open) => !open)}
        >
          {expanded ? copy.hidePartners : copy.showPartners}
        </button>
        <div id="partner-directory" hidden={!expanded} className="mt-6">
          {expanded && <PartnerDirectory country={country} copy={copy} locale={locale} onSelectCountry={setCountry} />}
        </div>
      </div>
    </section>
  )
}
