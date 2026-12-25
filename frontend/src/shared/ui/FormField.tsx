import { useId, type ReactNode } from 'react'

type ControlProps = { id: string; 'aria-describedby': string | undefined; 'aria-invalid': true | undefined; 'aria-required': true | undefined }

/**
 * Label, control, hint and inline error wired together for assistive technology. The control comes from a render prop so it gets the
 * generated `id`, `aria-describedby`, `aria-invalid` and `aria-required` without the caller threading them.
 */
export function FormField({ label, requiredLabel, required, hint, error, className, children }: {
  label: string
  /** Screen reader word for a required field, already translated (the star is decorative). */
  requiredLabel: string
  required?: boolean | undefined
  hint?: string | undefined
  error?: string | undefined
  className?: string
  children: (props: ControlProps) => ReactNode
}) {
  const id = useId()
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const describedBy = [hint ? hintId : '', error ? errorId : ''].filter(Boolean).join(' ')
  return (
    <div className={className ? `ws-form-field ${className}` : 'ws-form-field'}>
      <label htmlFor={id}>
        {label}
        {required && <span aria-hidden="true"> *</span>}
        {required && <span className="sr-only"> ({requiredLabel})</span>}
      </label>
      {children({ id, 'aria-describedby': describedBy || undefined, 'aria-invalid': error ? true : undefined, 'aria-required': required ? true : undefined })}
      {hint && <p id={hintId} className="ws-section-note">{hint}</p>}
      {error && <p id={errorId} className="ws-form-error">{error}</p>}
    </div>
  )
}
