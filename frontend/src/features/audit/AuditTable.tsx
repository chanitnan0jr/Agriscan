import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router'
import { formatDateTime } from '../../shared/i18n/date'
import { useLocale } from '../../shared/i18n/locale'
import type { AuditEntry } from './auditApi'
import { auditCopy } from './auditCopy'
import { describeMetadata, hasDetails, isFailedSignIn, personName, singleSide, summary, type Change } from './auditDescribe'

/** The sample or account acted on; a link only while there is something to open. */
function Item({ entry }: { entry: AuditEntry }) {
  const { locale } = useLocale()
  const t = auditCopy[locale]
  const { resource_type: type, resource_id: id, resource_exists: exists, target, actor, metadata } = entry
  // Something done to one's own account: the person is already in their column.
  if (!id || (type === 'user' && id === String(actor?.id))) return t.none
  if (type === 'sample') {
    return exists ? <Link to={`/samples/detail?${new URLSearchParams({ sample_id: id })}`} className="text-brand underline">{id}</Link> : id
  }
  if (target) {
    return exists ? <Link to={`/users?${new URLSearchParams({ search: target.email })}`} className="text-brand underline">{target.name}</Link> : target.name
  }
  const email = metadata['email']
  return typeof email === 'string' ? email : t.userNumber.replace('{id}', id)
}

function Changes({ entry, rows }: { entry: AuditEntry; rows: readonly Change[] }) {
  const { locale } = useLocale()
  const t = auditCopy[locale]
  const side = singleSide(entry)
  return (
    <table className="audit-changes">
      <thead>
        <tr>
          <th scope="col">{t.field}</th>
          {side ? <th scope="col">{t.value}</th> : <><th scope="col">{t.oldValue}</th><th scope="col">{t.newValue}</th></>}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key}>
            <th scope="row">{row.label}</th>
            {side ? <td>{row[side]}</td> : <><td>{row.from}</td><td>{row.to}</td></>}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** Longer values, such as notes, get the whole width of the panel. */
const WIDE_VALUE = 60

function Details({ entry }: { entry: AuditEntry }) {
  const { locale } = useLocale()
  const { changes, facts } = describeMetadata(entry, locale)
  return (
    <>
      {changes.length > 0 && <Changes entry={entry} rows={changes} />}
      {facts.length > 0 && (
        <dl className="audit-facts">
          {facts.map((fact) => (
            <div key={fact.key} className={fact.value.length > WIDE_VALUE ? 'audit-fact-wide' : undefined}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>
          ))}
        </dl>
      )}
    </>
  )
}

function Row({ entry, focused }: { entry: AuditEntry; focused: boolean }) {
  const { locale } = useLocale()
  const t = auditCopy[locale]
  const [open, setOpen] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  const time = useRef<HTMLTableCellElement>(null)
  const detailsId = useId()
  const when = formatDateTime(entry.created_at)
  const sentence = summary(entry, locale)

  // The first of the entries just loaded takes focus, so reading goes on where the list grew.
  useEffect(() => {
    if (focused) (toggle.current ?? time.current)?.focus()
  }, [focused])

  return (
    <>
      <tr>
        <th ref={time} scope="row" tabIndex={-1}><time dateTime={entry.created_at}>{when}</time></th>
        <td>
          {personName(entry, locale)}
          {entry.actor && <span className="audit-email">{entry.actor.email}</span>}
        </td>
        <td className="audit-what">
          {isFailedSignIn(entry) && <span className="ws-badge" data-tone="flagged">{t.failed}</span>} {sentence}
        </td>
        <td><Item entry={entry} /></td>
        <td className="audit-toggle">
          {hasDetails(entry, locale) && (
            <button ref={toggle} type="button" className="ws-control" aria-expanded={open} aria-controls={open ? detailsId : undefined}
              aria-label={`${open ? t.hideDetails : t.showDetails} · ${when} · ${sentence}`} onClick={() => setOpen(!open)}>
              {open ? t.hideDetails : t.showDetails}
            </button>
          )}
        </td>
      </tr>
      {open && (
        <tr id={detailsId}>
          <td colSpan={5} className="audit-detail-cell"><div className="audit-detail"><Details entry={entry} /></div></td>
        </tr>
      )}
    </>
  )
}

export function AuditTable({ rows, focusId }: { rows: readonly AuditEntry[]; focusId: number | null }) {
  const { locale } = useLocale()
  const t = auditCopy[locale]
  return (
    <div className="ws-table-frame">
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard users can scroll the table. */}
      <section className="ws-table-scroll audit-scroll" aria-label={t.listLabel} tabIndex={0}>
        <table className="ws-table audit-table">
          <caption className="sr-only">{t.listLabel}</caption>
          <thead>
            <tr>
              <th scope="col">{t.time}</th>
              <th scope="col">{t.person}</th>
              <th scope="col">{t.what}</th>
              <th scope="col">{t.item}</th>
              <th scope="col">{t.details}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((entry) => <Row key={entry.id} entry={entry} focused={entry.id === focusId} />)}
          </tbody>
        </table>
      </section>
    </div>
  )
}
