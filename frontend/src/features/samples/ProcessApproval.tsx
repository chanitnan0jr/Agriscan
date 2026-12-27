import { useMutation } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useOutletContext } from 'react-router'
import type { FieldError } from '../../shared/api/client'
import { fillTemplate, useLocale, type Locale } from '../../shared/i18n/locale'
import { ConfirmDialog } from '../../shared/ui/ConfirmDialog'
import { errorCodeKeys, formCopy } from './formCopy'
import {
  advanceBody, advanceFieldErrors, classifyAdvanceError, classifyReverseError, currentProcessState, emptyApprovalInputs, nextProcessState,
  previousProcessState, reverseBody, reverseFieldErrors, type AdvanceFailure, type ApprovalInputs, type ProcessState, type ReverseFailure,
} from './process'
import { processCopy, stateDescription, stateLabel } from './processCopy'
import { Field } from './SampleForm'
import type { SamplesOutletContext } from './SamplesBoundary'
import { advanceProcess, reverseProcess, type SampleDetail } from './samplesApi'

type Copy = (typeof processCopy)[Locale]

/** Localized text of a field error, reusing the form's wording; unknown codes show the server message. */
const errorKeys: Readonly<Record<string, keyof (typeof formCopy)[Locale]>> = errorCodeKeys

function fieldErrorText(error: FieldError | undefined, locale: Locale): string | undefined {
  if (!error) return undefined
  const key = errorKeys[error.code]
  return key ? formCopy[locale][key] : error.message
}

/** What the dialog says when approving failed; the conflicts offer a reload because the page is out of date. */
function failureMessage(failure: AdvanceFailure, t: Copy, onReload: () => void): ReactNode {
  const reload = <button type="button" className="ws-control" onClick={onReload}>{t.reload}</button>
  switch (failure.kind) {
    case 'order': return <>{t.orderTitle} {t.orderBody} {reload}</>
    case 'complete': return <>{t.completeTitle} {t.completeBody} {reload}</>
    case 'conflict': return <>{t.conflictTitle} {t.conflictBody} {reload}</>
    case 'denied': return t.denied
    case 'missing': return t.missing
    case 'invalid': return t.errGeneral
    default: return t.failed
  }
}

/** What the take-back dialog says when reversing failed; the conflicts offer a reload because the page is out of date. */
function reverseFailureMessage(failure: ReverseFailure, t: Copy, onReload: () => void): ReactNode {
  const reload = <button type="button" className="ws-control" onClick={onReload}>{t.reload}</button>
  switch (failure.kind) {
    case 'order': return <>{t.orderTitle} {t.reverseOrderBody} {reload}</>
    case 'start': return <>{t.startTitle} {t.startBody} {reload}</>
    case 'conflict': return <>{t.conflictTitle} {t.reverseConflictBody} {reload}</>
    case 'denied': return t.reverseDenied
    case 'missing': return t.missing
    case 'invalid': return t.reverseErrGeneral
    default: return t.reverseFailed
  }
}

function ApprovalForm({ detail, next, onApproved, onReload }: {
  detail: SampleDetail; next: ProcessState; onApproved: (saved: SampleDetail) => void; onReload: () => void
}) {
  const { locale } = useLocale()
  const t = processCopy[locale]
  const { token, signInAgain } = useOutletContext<SamplesOutletContext>()
  const [inputs, setInputs] = useState(emptyApprovalInputs)
  const [open, setOpen] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const approve = useMutation({
    mutationFn: () => advanceProcess(detail.sample_id, advanceBody(next, inputs, detail.updated_at), token),
    onSuccess: (saved) => {
      setOpen(false)
      setInputs(emptyApprovalInputs)
      onApproved(saved)
    },
    onError: (error) => {
      const failed = classifyAdvanceError(error)
      if (failed.kind === 'expired') signInAgain()
      if (failed.kind === 'expired' || Object.keys(advanceFieldErrors(failed)).length > 0) setOpen(false)
    },
  })
  const failure = approve.isError ? classifyAdvanceError(approve.error) : null
  const errors = advanceFieldErrors(failure)
  const onFields = Object.keys(errors).length > 0

  // A 422 about the inputs closes the dialog; the first field it names gets the focus.
  useEffect(() => {
    if (onFields) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [onFields])

  function change(field: keyof ApprovalInputs, text: string) {
    setInputs((previous) => ({ ...previous, [field]: text }))
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    approve.reset()
    setOpen(true)
  }
  function reload() {
    setOpen(false)
    approve.reset()
    onReload()
  }

  return (
    <form ref={formRef} className="process-approve-form" noValidate onSubmit={submit}>
      <Field label={t.testIdLabel} error={fieldErrorText(errors['test_id'], locale)}>
        {(props) => <input {...props} className="ws-field font-mono" name="test_id" value={inputs.test_id} maxLength={100} autoComplete="off"
          onChange={(event) => change('test_id', event.currentTarget.value)} />}
      </Field>
      <Field label={t.performedByLabel} hint={t.performedByHint} error={fieldErrorText(errors['performed_by'], locale)}>
        {(props) => <input {...props} className="ws-field" name="performed_by" value={inputs.performed_by} maxLength={255} autoComplete="off"
          onChange={(event) => change('performed_by', event.currentTarget.value)} />}
      </Field>
      <Field label={t.notesLabel} error={fieldErrorText(errors['notes'], locale)}>
        {(props) => <textarea {...props} className="ws-field" name="notes" rows={3} maxLength={4096} value={inputs.notes}
          onChange={(event) => change('notes', event.currentTarget.value)} />}
      </Field>
      <div className="sample-form-actions">
        <button type="submit" className="ws-control ws-primary">{t.approve}</button>
      </div>
      <ConfirmDialog
        open={open}
        tone="primary"
        title={t.confirmTitle}
        description={fillTemplate(t.confirmBody, { id: detail.sample_id, state: stateLabel(locale, next) })}
        confirmLabel={approve.isPending ? t.approving : t.confirm}
        cancelLabel={t.cancel}
        pending={approve.isPending}
        error={failure && !onFields ? failureMessage(failure, t, reload) : undefined}
        onConfirm={() => approve.mutate()}
        onCancel={() => setOpen(false)}
      />
    </form>
  )
}

function ReverseStep({ detail, current, previous, onReversed, onReload }: {
  detail: SampleDetail; current: ProcessState; previous: ProcessState
  onReversed: (saved: SampleDetail) => void; onReload: () => void
}) {
  const { locale } = useLocale()
  const t = processCopy[locale]
  const { token, signInAgain } = useOutletContext<SamplesOutletContext>()
  const [reason, setReason] = useState('')
  const [open, setOpen] = useState(false)
  const [missing, setMissing] = useState(false)
  const reasonRef = useRef<HTMLTextAreaElement>(null)
  const reverse = useMutation({
    mutationFn: () => reverseProcess(detail.sample_id, reverseBody(current, reason, detail.updated_at), token),
    onSuccess: (saved) => {
      setOpen(false)
      setReason('')
      onReversed(saved)
    },
    onError: (error) => {
      if (classifyReverseError(error).kind === 'expired') {
        setOpen(false)
        signInAgain()
      }
    },
  })
  const failure = reverse.isError ? classifyReverseError(reverse.error) : null
  const refused = fieldErrorText(reverseFieldErrors(failure)['reason'], locale)
  function show() {
    reverse.reset()
    setMissing(false)
    setOpen(true)
  }
  function reload() {
    setOpen(false)
    onReload()
  }
  function confirm() {
    if (reason.trim() === '') {
      reverse.reset()
      setMissing(true)
      reasonRef.current?.focus()
      return
    }
    setMissing(false)
    reverse.mutate()
  }

  // The dialog puts the focus on Cancel after a failed attempt; a refused reason is what the person must mend.
  useEffect(() => {
    if (refused) reasonRef.current?.focus()
  }, [refused])

  return (
    <>
      <div className="sample-form-actions">
        <button type="button" className="ws-control" onClick={show}>
          {fillTemplate(t.takeBack, { step: stateLabel(locale, current) })}
        </button>
      </div>
      <ConfirmDialog
        open={open}
        tone="primary"
        title={t.takeBackTitle}
        description={fillTemplate(t.takeBackBody, { id: detail.sample_id, state: stateLabel(locale, previous) })}
        confirmLabel={reverse.isPending ? t.takingBack : t.takeBackConfirm}
        cancelLabel={t.cancel}
        pending={reverse.isPending}
        error={failure && !refused ? reverseFailureMessage(failure, t, reload) : undefined}
        onConfirm={confirm}
        onCancel={() => setOpen(false)}
      >
        <Field label={t.reasonLabel} required error={missing ? formCopy[locale].errMissing : refused}>
          {(props) => <textarea {...props} ref={reasonRef} className="ws-field" name="reason" rows={3} maxLength={4096} value={reason}
            onChange={(event) => setReason(event.currentTarget.value)} />}
        </Field>
      </ConfirmDialog>
    </>
  )
}

type Notice = { readonly kind: 'approved' | 'takenBack'; readonly state: ProcessState }

/** Administrator-only card: shows the step after the current one and approves it, one step at a time. */
export function ProcessApproval({ detail, onSaved, onReload }: {
  detail: SampleDetail; onSaved: (saved: SampleDetail) => void; onReload: () => void
}) {
  const { locale } = useLocale()
  const t = processCopy[locale]
  const { canAdvanceProcess, canReverseProcess } = useOutletContext<SamplesOutletContext>()
  const titleId = useId()
  const noticeRef = useRef<HTMLOutputElement>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const current = currentProcessState(detail.process_logs)
  const next = nextProcessState(current)
  const previous = previousProcessState(detail.process_logs)

  // The closing dialog hands focus back to the button; the confirmation is what changed, and on the last step the form is gone.
  useEffect(() => {
    if (notice) noticeRef.current?.focus()
  }, [notice])

  function reload() {
    setNotice(null)
    onReload()
  }

  return (
    <section className="ws-surface" aria-labelledby={titleId}>
      <div className="ws-surface-body process-approval">
        <h2 id={titleId} className="ws-section-title">{t.approveTitle}</h2>
        <output ref={noticeRef} tabIndex={-1} className={notice ? 'ws-notice' : 'sr-only'}>
          {notice?.kind === 'approved' && fillTemplate(t.approved, { state: stateLabel(locale, notice.state) })}
          {notice?.kind === 'takenBack' && fillTemplate(t.takenBack, { state: stateLabel(locale, notice.state) })}
        </output>
        {canAdvanceProcess && (next === null ? <p className="process-done">{t.allDone}</p> : (
          <>
            <p className="ws-section-note">{t.approveIntro}</p>
            <p className="process-transition">
              <span>{t.from}: <strong>{current ? stateLabel(locale, current) : '—'}</strong></span>
              <span aria-hidden="true">→</span>
              <span>{t.to}: <strong>{stateLabel(locale, next)}</strong></span>
            </p>
            <p className="ws-section-note">{stateDescription(locale, next)}</p>
            <ApprovalForm detail={detail} next={next}
              onReload={reload}
              onApproved={(saved) => {
                setNotice({ kind: 'approved', state: next })
                onSaved(saved)
              }} />
          </>
        ))}
        {canReverseProcess && current && previous && (
          <ReverseStep detail={detail} current={current} previous={previous} onReload={reload}
            onReversed={(saved) => {
              setNotice({ kind: 'takenBack', state: current })
              onSaved(saved)
            }} />
        )}
      </div>
    </section>
  )
}
