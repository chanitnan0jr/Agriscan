import { GuidePage } from '../features/guide/GuidePage'
import { useLocale } from '../shared/i18n/locale'
import { guideLabels } from './guideLabels'

/** /guide with the other features' button names; loaded lazily so their text stays out of the first download. */
export default function GuideRoute() {
  const { locale } = useLocale()
  return <GuidePage labels={guideLabels[locale]} />
}
