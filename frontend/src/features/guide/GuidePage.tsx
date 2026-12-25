import { useMemo } from 'react'
import { Link, useLocation } from 'react-router'
import { useLocale } from '../../shared/i18n/locale'
import { PageHeading } from '../../shared/ui/PageHeading'
import { useAuth } from '../auth/auth'
import { GuideBlocks } from './GuideBlocks'
import { guideSections, type GuideLabels } from './guideContent'
import { guideCopy } from './guideCopy'
import { useHashTarget } from './useHashTarget'
import './Guide.css'

/** /guide: the user guide, open to everyone. */
export function GuidePage({ labels }: { labels: GuideLabels }) {
  const { locale } = useLocale()
  const t = guideCopy[locale]
  const { session } = useAuth()
  const { hash } = useLocation()
  const sections = useMemo(() => guideSections(locale, labels), [locale, labels])
  useHashTarget()
  return (
    <section className="ws-page guide-page">
      <PageHeading title={t.title} description={t.subtitle}
        actions={session && <Link to="/guide/api" className="ws-control">{t.apiReference}</Link>} />
      <div className="guide-layout">
        <nav aria-label={t.contents} className="ws-surface guide-toc">
          <p className="ws-section-title">{t.contents}</p>
          <ol>
            {sections.map((section) => (
              <li key={section.id}>
                <Link to={{ hash: section.id }} aria-current={hash === `#${section.id}` ? 'location' : undefined}>{section.title}</Link>
              </li>
            ))}
          </ol>
        </nav>
        <div className="guide-sections">
          {sections.map((section) => (
            <section key={section.id} className="ws-surface ws-surface-body guide-section" aria-labelledby={section.id}>
              <h2 id={section.id} tabIndex={-1} className="guide-heading ws-heading">{section.title}</h2>
              {section.audience && <p className="guide-audience">{section.audience}</p>}
              <GuideBlocks blocks={section.blocks} />
            </section>
          ))}
        </div>
      </div>
    </section>
  )
}
