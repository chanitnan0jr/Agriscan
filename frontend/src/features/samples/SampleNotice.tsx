import { useLocation } from 'react-router'
import { useLocale } from '../../shared/i18n/locale'
import { fillId, formCopy } from './formCopy'
import { readSampleNotice } from './sampleWrite'

/** Confirms the write that led to this page (created / saved / deleted), passed through router state. */
export function SampleNotice() {
  const { locale } = useLocale()
  const notice = readSampleNotice(useLocation().state)
  if (!notice) return null
  return <output className="ws-notice">{fillId(formCopy[locale][notice.kind], notice.id)}</output>
}
