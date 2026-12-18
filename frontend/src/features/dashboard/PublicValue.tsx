import { useLocale } from '../../shared/i18n/locale'
import { publicCopy } from './publicCopy'

/** A published figure, or an em dash with an accessible "withheld" label — never a zero. */
export function PublicValue({ value }: { value: string | null }) {
  const { locale } = useLocale()
  if (value !== null) return <span className="tabular-nums">{value}</span>
  return <span className="public-withheld" title={publicCopy[locale].suppressed}>—<span className="sr-only">{publicCopy[locale].suppressed}</span></span>
}
