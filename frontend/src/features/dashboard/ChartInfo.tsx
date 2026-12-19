import { Info } from 'lucide-react'
import { useLocale } from '../../shared/i18n/locale'
import { dashboardCopy } from './copy'

/** Small info icon beside a chart heading; the description is the accessible name and the hover tooltip. */
export function ChartInfo({ text }: { text: string }) {
  const { locale } = useLocale()
  return (
    <button type="button" className="db-info" title={text} aria-label={dashboardCopy[locale].chartInfo + ': ' + text}>
      <Info aria-hidden="true" className="size-3.5" />
    </button>
  )
}
