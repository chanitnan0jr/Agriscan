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

const approvalInputs: ReadonlySet<string> = new Set(['test_id', 'notes'])

/** Field errors of a 422 for the only inputs the card has (test_id and notes), keyed by input name. */
export function advanceFieldErrors(failure: AdvanceFailure | null): Readonly<Record<string, FieldError>> {
  const byField: Record<string, FieldError> = {}
  if (failure?.kind !== 'invalid') return byField
  for (const error of failure.errors) if (approvalInputs.has(error.field)) byField[error.field] = error
  return byField
}

/** POST body: the next state plus the optional inputs, only when filled. */
export function advanceBody(state: ProcessState, testId: string, notes: string, updatedAt: string): SampleWriteBody {
  const body: Record<string, string> = { state, updated_at: updatedAt }
  if (testId.trim() !== '') body['test_id'] = testId.trim()
  if (notes.trim() !== '') body['notes'] = notes.trim()
  return body
}
