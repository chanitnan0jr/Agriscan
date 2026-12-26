import type { MouseEvent } from 'react'
import { Link } from 'react-router'
import { useLocale } from '../../shared/i18n/locale'
import { auditCopy } from './auditCopy'

/** The press leaves the focus where it is, in the sample box for one: only a finished click may take it away. */
export function AuditClearLink({ className, onCleared }: { className: string; onCleared: () => void }) {
  const { locale } = useLocale()

  function click(event: MouseEvent) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return // opens elsewhere; this page keeps its filters
    onCleared()
  }

  return <Link to="/audit" className={className} onMouseDown={(event) => event.preventDefault()} onClick={click}>{auditCopy[locale].clear}</Link>
}
