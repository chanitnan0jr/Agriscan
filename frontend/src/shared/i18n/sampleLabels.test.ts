import { expect, it } from 'vitest'
import { choiceCopy, foodCopy, processStateCopy, regionNames, sortCopy, stateLabel, statusCopy } from './sampleLabels'

it('has the same stored values in English and Thai', () => {
  for (const copy of [statusCopy, processStateCopy, choiceCopy, foodCopy, sortCopy, regionNames]) expect(Object.keys(copy.th)).toEqual(Object.keys(copy.en))
  for (const field of ['purpose', 'sample_type', 'processing_type', 'screening_result'] as const) {
    expect(Object.keys(choiceCopy.th[field])).toEqual(Object.keys(choiceCopy.en[field]))
  }
})

it('names a process state and shows an unknown one as sent', () => {
  expect(stateLabel('en', 'analyzing')).toBe('Analyzing')
  expect(stateLabel('th', 'completed')).toBe('เสร็จสิ้น')
  expect(stateLabel('en', 'archived')).toBe('archived')
})
