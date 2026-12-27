import { ApiError, type FieldError } from '../../shared/api/client'
import { classifyWriteError, type WriteFailure } from './sampleWrite'
import type { ProcessLog, SampleWriteBody } from './samplesApi'

/** The process states in the only order they can be approved; the API enforces the same order. */
export const processStates = ['registered', 'preparing', 'prepared', 'analyzing', 'recorded', 'completed'] as const
export type ProcessState = (typeof processStates)[number]

function isProcessState(value: string): value is ProcessState {
  return processStates.some((state) => state === value)
}

/** The state of the newest log, or null when the sample has none (or only a state this app does not know). */
export function currentProcessState(logs: readonly ProcessLog[]): ProcessState | null {
  const latest = logs.at(-1)?.state
  return latest !== undefined && isProcessState(latest) ? latest : null
}

/** The step an administrator can approve next, or null once the process is completed. A sample without logs starts at registered. */
export function nextProcessState(current: ProcessState | null): ProcessState | null {
  return processStates[current === null ? 0 : processStates.indexOf(current) + 1] ?? null
}

/** The step that remains after taking back the latest log, or null when only registered is left (or a state this app does not know). */
export function previousProcessState(logs: readonly ProcessLog[]): ProcessState | null {
  const latest = currentProcessState(logs)
  if (latest === null || latest === 'registered') return null
  const remaining = logs.at(-2)?.state
  return remaining !== undefined && isProcessState(remaining) ? remaining : null
}

export type AdvanceFailure =
  | WriteFailure
  | { readonly kind: 'order' }
  | { readonly kind: 'complete' }

/** Maps an approval error onto what the card should show; the two process conflicts have their own messages. */
export function classifyAdvanceError(error: unknown): AdvanceFailure {
  if (error instanceof ApiError && error.code === 'PROCESS_STEP_OUT_OF_ORDER') return { kind: 'order' }
  if (error instanceof ApiError && error.code === 'PROCESS_COMPLETE') return { kind: 'complete' }
  return classifyWriteError(error)
}

export type ReverseFailure =
  | WriteFailure
  | { readonly kind: 'order' }
  | { readonly kind: 'start' }

/** Maps a take-back error onto what the dialog should show; the two reverse conflicts have their own messages. */
export function classifyReverseError(error: unknown): ReverseFailure {
  if (error instanceof ApiError && error.code === 'PROCESS_STEP_OUT_OF_ORDER') return { kind: 'order' }
  if (error instanceof ApiError && error.code === 'PROCESS_AT_START') return { kind: 'start' }
  return classifyWriteError(error)
}

/** Field errors of a 422 for the take-back reason, keyed by input name. */
export function reverseFieldErrors(failure: ReverseFailure | null): Readonly<Record<string, FieldError>> {
  const byField: Record<string, FieldError> = {}
  if (failure?.kind !== 'invalid') return byField
  for (const error of failure.errors) if (error.field === 'reason') byField[error.field] = error
  return byField
}

/** POST body: the latest state the page showed, the trimmed reason and the version. */
export function reverseBody(state: ProcessState, reason: string, updatedAt: string): SampleWriteBody {
  return { state, reason: reason.trim(), updated_at: updatedAt }
}

/** The optional inputs of the approval card, by API name. */
export type ApprovalInputs = { readonly test_id: string; readonly performed_by: string; readonly notes: string }
export const emptyApprovalInputs: ApprovalInputs = { test_id: '', performed_by: '', notes: '' }

/** Field errors of a 422 for the inputs the card has, keyed by input name. */
export function advanceFieldErrors(failure: AdvanceFailure | null): Readonly<Record<string, FieldError>> {
  const byField: Record<string, FieldError> = {}
  if (failure?.kind !== 'invalid') return byField
  for (const error of failure.errors) if (error.field in emptyApprovalInputs) byField[error.field] = error
  return byField
}

/** POST body: the next state plus the optional inputs, only when filled. */
export function advanceBody(state: ProcessState, inputs: ApprovalInputs, updatedAt: string): SampleWriteBody {
  const body: Record<string, string> = { state, updated_at: updatedAt }
  for (const [field, text] of Object.entries(inputs)) if (text.trim() !== '') body[field] = text.trim()
  return body
}
