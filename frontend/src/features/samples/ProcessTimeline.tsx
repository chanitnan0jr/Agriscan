import { formatDateTime } from '../../shared/i18n/date'
import { useLocale } from '../../shared/i18n/locale'
import { noteText, processCopy, stateDescription, stateLabel } from './processCopy'
import type { ProcessLog } from './samplesApi'

function LogMeta({ log }: { log: ProcessLog }) {
  const { locale } = useLocale()
  const t = processCopy[locale]
  return (
    <>
      <p className="process-step-meta">
        <time dateTime={log.created_at}>{formatDateTime(log.created_at)}</time>
        {' · '}
        {t.by} {log.conducted_by ?? t.unknownActor}
      </p>
      {log.performed_by !== '' && <p className="process-step-extra"><span>{t.performedBy}:</span> {log.performed_by}</p>}
      {log.test_id !== '' && <p className="process-step-extra"><span>{t.testId}:</span> <span className="font-mono">{log.test_id}</span></p>}
      {log.notes !== '' && <p className="process-step-extra"><span>{t.notes}:</span> {noteText(locale, log.notes)}</p>}
    </>
  )
}

/** Every step the sample went through, oldest first; the newest one is the current step. */
export function ProcessTimeline({ logs, flagged }: { logs: readonly ProcessLog[]; flagged: boolean }) {
  const { locale } = useLocale()
  const t = processCopy[locale]
  return (
    <section className="ws-surface" aria-labelledby="sample-process">
      <div className="ws-surface-body">
        <h2 id="sample-process" className="ws-section-title">{t.timelineTitle}</h2>
        {flagged && <p className="ws-section-note">{t.flaggedNote}</p>}
        {logs.length === 0 ? (
          <output className="ws-state">{t.timelineEmpty}</output>
        ) : (
          <ol className="process-timeline" aria-label={t.timelineLabel}>
            {logs.map((log, index) => (
              <li key={`${log.state}:${log.created_at}`} aria-current={index === logs.length - 1 ? 'step' : undefined}>
                <p className="process-step-title">
                  <span>{stateLabel(locale, log.state)}</span>
                  {index === logs.length - 1 && <span className="ws-badge" data-tone="neutral">{t.current}</span>}
                </p>
                <p className="ws-section-note">{stateDescription(locale, log.state)}</p>
                <LogMeta log={log} />
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  )
}
