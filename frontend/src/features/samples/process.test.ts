import { describe, expect, it } from 'vitest'
import { ApiError } from '../../shared/api/client'
import { advanceBody, advanceFieldErrors, classifyAdvanceError, currentProcessState, emptyApprovalInputs, nextProcessState, processStates } from './process'
import type { ProcessLog } from './samplesApi'

const log = (state: string): ProcessLog => ({ state, test_id: '', notes: '', conducted_by: null, performed_by: '', created_at: '2026-05-01T00:00:00Z' })
const problem = (status: number, code: string, fieldErrors: ApiError['fieldErrors'] = []) => new ApiError(status, code, 'detail', 'req', fieldErrors)

describe('process states', () => {
  it('lists the six legacy states in approval order', () => {
    expect(processStates).toEqual(['registered', 'preparing', 'prepared', 'analyzing', 'recorded', 'completed'])
  })

  it('reads the current state from the newest log and ignores unknown states', () => {
    expect(currentProcessState([log('registered'), log('preparing')])).toBe('preparing')
    expect(currentProcessState([])).toBeNull()
    expect(currentProcessState([log('registered'), log('archived')])).toBeNull()
  })

  it('walks one step at a time, starts at registered without logs and ends after completed', () => {
    expect(nextProcessState(null)).toBe('registered')
    expect(processStates.slice(0, -1).map((state) => nextProcessState(state))).toEqual(processStates.slice(1))
    expect(nextProcessState('completed')).toBeNull()
  })
})

describe('classifyAdvanceError', () => {
  it('gives the two process conflicts their own kinds', () => {
    expect(classifyAdvanceError(problem(409, 'PROCESS_STEP_OUT_OF_ORDER'))).toEqual({ kind: 'order' })
    expect(classifyAdvanceError(problem(409, 'PROCESS_COMPLETE'))).toEqual({ kind: 'complete' })
  })

  it.each([
    [409, 'VERSION_CONFLICT', 'conflict'], [401, 'X', 'expired'], [403, 'INSUFFICIENT_PERMISSION', 'denied'],
    [404, 'RESOURCE_NOT_FOUND', 'missing'], [503, 'SERVICE_UNAVAILABLE', 'failed'], [400, 'VALIDATION_ERROR', 'failed'],
  ] as const)('falls back to the shared write errors: %i %s is %s', (status, code, kind) => {
    expect(classifyAdvanceError(problem(status, code))).toEqual({ kind })
  })

  it('treats a 422 with fields as invalid and anything that is not an API problem as failed', () => {
    const errors = [{ field: 'notes', code: 'VALIDATION_ERROR', message: 'too long' }]
    expect(classifyAdvanceError(problem(422, 'SAMPLE_INVALID', errors))).toEqual({ kind: 'invalid', errors })
    expect(classifyAdvanceError(new TypeError('offline'))).toEqual({ kind: 'failed' })
  })
})

describe('advanceFieldErrors', () => {
  it('keys only the inputs of the card by name', () => {
    const errors = [
      { field: 'test_id', code: 'INVALID_TEXT', message: 'a' }, { field: 'notes', code: 'VALIDATION_ERROR', message: 'b' },
      { field: 'performed_by', code: 'VALIDATION_ERROR', message: 'd' }, { field: 'state', code: 'INVALID_ENUM', message: 'c' },
    ]
    expect(advanceFieldErrors({ kind: 'invalid', errors })).toEqual({ test_id: errors[0], notes: errors[1], performed_by: errors[2] })
  })

  it('is empty for no failure and for every other kind', () => {
    expect(advanceFieldErrors(null)).toEqual({})
    expect(advanceFieldErrors({ kind: 'order' })).toEqual({})
    expect(advanceFieldErrors({ kind: 'conflict' })).toEqual({})
  })
})

describe('advanceBody', () => {
  it('sends the state and version, plus each input only when filled, trimmed', () => {
    expect(advanceBody('preparing', emptyApprovalInputs, 'v1')).toEqual({ state: 'preparing', updated_at: 'v1' })
    expect(advanceBody('preparing', { test_id: '  ', notes: '\n', performed_by: '\t' }, 'v1')).toEqual({ state: 'preparing', updated_at: 'v1' })
    expect(advanceBody('analyzing', { test_id: ' T-9 ', notes: ' ok ', performed_by: ' Nok ' }, 'v2'))
      .toEqual({ state: 'analyzing', updated_at: 'v2', test_id: 'T-9', notes: 'ok', performed_by: 'Nok' })
  })
})
