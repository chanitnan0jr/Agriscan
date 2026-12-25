import { expect, it } from 'vitest'
import { choiceCopy, foodCopy, noteText, processStateCopy, regionNames, sortCopy, stateLabel, statusCopy } from './sampleLabels'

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

it('localizes the notes the backend writes itself and leaves typed notes alone', () => {
  expect(noteText('en', 'Completed automatically: test results were recorded')).toBe('Completed automatically: test results were recorded')
  expect(noteText('th', 'Completed automatically: test results were recorded')).toBe('เสร็จสิ้นอัตโนมัติ: บันทึกผลการทดสอบแล้ว')
  expect(noteText('en', 'Backfilled from existing status')).toBe('Added from the status the sample already had')
  expect(noteText('th', 'Backfilled from existing status')).toBe('เพิ่มจากสถานะเดิมของตัวอย่าง')
  expect(noteText('th', 'Milled twice')).toBe('Milled twice')
})
