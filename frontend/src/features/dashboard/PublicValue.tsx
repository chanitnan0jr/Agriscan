import { useLocale } from '../../shared/i18n/locale'
import { publicCopy } from './publicCopy'

/** A published figure, or an em dash labelled as missing when the value does not exist — never a zero. */
export function PublicValue({ value }: { value: string | null }) {
  const { locale } = useLocale()
  if (value !== null) return <span className="tabular-nums">{value}</span>
  return <span className="public-no-value" title={publicCopy[locale].noValue}>—<span className="sr-only">{publicCopy[locale].noValue}</span></span>
}
