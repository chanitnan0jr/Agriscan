import { expect, it } from 'vitest'
import { processStates } from './process'
import { fillCopy, noteText, processCopy, processStateCopy, stateDescription, stateLabel } from './processCopy'

it('keeps every process string available and non-empty in both languages', () => {
  expect(Object.keys(processCopy.th)).toEqual(Object.keys(processCopy.en))
  for (const copy of [processCopy.en, processCopy.th]) expect(Object.values(copy).every((text) => text.trim().length > 0)).toBe(true)
})

it('describes every state in both languages, in approval order', () => {
  for (const locale of ['en', 'th'] as const) {
    expect(Object.keys(processStateCopy[locale])).toEqual([...processStates])
    for (const state of processStates) {
      expect(stateLabel(locale, state)).toBe(processStateCopy[locale][state].label)
      expect(stateDescription(locale, state)).not.toBe('')
    }
  }
  expect(stateLabel('en', 'recorded')).toBe('Recorded')
  expect(stateDescription('th', 'registered')).toBe('รับตัวอย่างดิบแล้ว')
})

it('shows a state this app does not know as sent, without a description', () => {
  expect(stateLabel('en', 'archived')).toBe('archived')
  expect(stateDescription('th', 'archived')).toBe('')
})

it('fills placeholders and leaves unknown ones untouched', () => {
  expect(fillCopy('Move {id} to "{state}"', { id: 'A-1', state: 'Prepared' })).toBe('Move A-1 to "Prepared"')
  expect(fillCopy('{id} {other}', { id: 'A-1' })).toBe('A-1 {other}')
})

it('localizes the notes the backend writes itself and leaves typed notes alone', () => {
  expect(noteText('en', 'Completed automatically: test results were recorded')).toBe('Completed automatically: test results were recorded')
  expect(noteText('th', 'Completed automatically: test results were recorded')).toBe('เสร็จสิ้นอัตโนมัติ: บันทึกผลการทดสอบแล้ว')
  expect(noteText('en', 'Backfilled from existing status')).toBe('Added from the status the sample already had')
  expect(noteText('th', 'Backfilled from existing status')).toBe('เพิ่มจากสถานะเดิมของตัวอย่าง')
  expect(noteText('th', 'Milled twice')).toBe('Milled twice')
})
