import type { Locale } from '../../shared/i18n/locale'
import type { ProcessState } from './process'

const en = {
  timelineTitle: 'Process timeline', timelineEmpty: 'No process steps have been recorded yet.', timelineLabel: 'Process steps',
  by: 'by', testId: 'Test ID', notes: 'Notes', unknownActor: 'a removed account', current: 'Current step',
  approveTitle: 'Approve next step', approveIntro: 'Each step is approved by an administrator, one at a time and in order. Your account is recorded.',
  from: 'Current', to: 'Next', allDone: 'All process steps completed',
  testIdLabel: 'Test ID (optional)', notesLabel: 'Notes (optional)', approve: 'Approve step',
  confirmTitle: 'Approve this step?', confirmBody: 'Move sample {id} to "{state}"? The step is recorded under your name and cannot be undone.',
  confirm: 'Approve', approving: 'Approving…', cancel: 'Cancel',
  approved: 'Step approved: {state}.',
  orderTitle: 'The process moved on while you were looking.', orderBody: 'Only the next step can be approved. Reload to see the current step.',
  completeTitle: 'This sample is already completed.', completeBody: 'Reload to see the full timeline.',
  conflictTitle: 'Someone else changed this sample first.', conflictBody: 'Reload the latest version, then approve again if the step is still needed.',
  reload: 'Reload latest',
  denied: 'Only administrators can approve process steps.', missing: 'This sample no longer exists.', failed: 'Could not approve the step. Try again.',
  errGeneral: 'The step could not be approved. Check the fields and try again.',
  flaggedNote: 'This sample is flagged for review, so it keeps the Flagged status while its process steps advance.',
}

type ProcessCopy = { [Key in keyof typeof en]: string }

export const processCopy = {
  en,
  th: {
    timelineTitle: 'ขั้นตอนการดำเนินงาน', timelineEmpty: 'ยังไม่มีการบันทึกขั้นตอน', timelineLabel: 'ขั้นตอนการดำเนินงาน',
    by: 'โดย', testId: 'รหัสการทดสอบ', notes: 'หมายเหตุ', unknownActor: 'บัญชีที่ถูกลบแล้ว', current: 'ขั้นตอนปัจจุบัน',
    approveTitle: 'อนุมัติขั้นตอนถัดไป', approveIntro: 'ผู้ดูแลระบบอนุมัติทีละขั้นตามลำดับ ระบบจะบันทึกบัญชีของคุณไว้',
    from: 'ปัจจุบัน', to: 'ถัดไป', allDone: 'ดำเนินการครบทุกขั้นตอนแล้ว',
    testIdLabel: 'รหัสการทดสอบ (ไม่บังคับ)', notesLabel: 'หมายเหตุ (ไม่บังคับ)', approve: 'อนุมัติขั้นตอน',
    confirmTitle: 'อนุมัติขั้นตอนนี้หรือไม่', confirmBody: 'เลื่อนตัวอย่าง {id} ไปที่ "{state}" ใช่หรือไม่ ขั้นตอนจะถูกบันทึกในชื่อของคุณและย้อนกลับไม่ได้',
    confirm: 'อนุมัติ', approving: 'กำลังอนุมัติ…', cancel: 'ยกเลิก',
    approved: 'อนุมัติขั้นตอนแล้ว: {state}',
    orderTitle: 'ขั้นตอนเปลี่ยนไปแล้วระหว่างที่คุณดูอยู่', orderBody: 'อนุมัติได้เฉพาะขั้นตอนถัดไป โหลดใหม่เพื่อดูขั้นตอนปัจจุบัน',
    completeTitle: 'ตัวอย่างนี้ดำเนินการเสร็จสิ้นแล้ว', completeBody: 'โหลดใหม่เพื่อดูไทม์ไลน์ทั้งหมด',
    conflictTitle: 'มีผู้อื่นแก้ไขตัวอย่างนี้ก่อนคุณ', conflictBody: 'โหลดเวอร์ชันล่าสุด แล้วอนุมัติอีกครั้งหากขั้นตอนนี้ยังจำเป็น',
    reload: 'โหลดเวอร์ชันล่าสุด',
    denied: 'เฉพาะผู้ดูแลระบบเท่านั้นที่อนุมัติขั้นตอนได้', missing: 'ไม่พบตัวอย่างนี้แล้ว', failed: 'อนุมัติขั้นตอนไม่สำเร็จ ลองอีกครั้ง',
    errGeneral: 'อนุมัติขั้นตอนไม่สำเร็จ ตรวจสอบช่องกรอกแล้วลองอีกครั้ง',
    flaggedNote: 'ตัวอย่างนี้ติดธงให้ตรวจสอบ จึงคงสถานะ "ต้องตรวจสอบ" แม้ขั้นตอนจะเดินหน้าต่อ',
  },
} satisfies Record<Locale, ProcessCopy>

/** Legacy wording: label and one-line description of each state. */
export const processStateCopy = {
  en: {
    registered: { label: 'Registered', description: 'Raw sample received' },
    preparing: { label: 'Preparing', description: 'Researcher preparing sample for test' },
    prepared: { label: 'Prepared', description: 'Preparing process finished' },
    analyzing: { label: 'Analyzing', description: 'Testing machine is ready and analyzing' },
    recorded: { label: 'Recorded', description: 'Test result extracted' },
    completed: { label: 'Completed', description: 'Test result recorded on dashboard' },
  },
  th: {
    registered: { label: 'ลงทะเบียน', description: 'รับตัวอย่างดิบแล้ว' },
    preparing: { label: 'กำลังเตรียม', description: 'นักวิจัยกำลังเตรียมตัวอย่างสำหรับการทดสอบ' },
    prepared: { label: 'เตรียมเสร็จ', description: 'กระบวนการเตรียมตัวอย่างเสร็จสิ้น' },
    analyzing: { label: 'กำลังวิเคราะห์', description: 'เครื่องทดสอบพร้อมและกำลังวิเคราะห์' },
    recorded: { label: 'บันทึกผล', description: 'ดึงผลการทดสอบออกมาแล้ว' },
    completed: { label: 'เสร็จสิ้น', description: 'บันทึกผลการทดสอบบนแดชบอร์ดแล้ว' },
  },
} as const satisfies Record<Locale, Record<ProcessState, { label: string; description: string }>>

/** Label of a state; a state this app does not know is shown as sent. */
export function stateLabel(locale: Locale, state: string): string {
  return (processStateCopy[locale] as Readonly<Record<string, { label: string }>>)[state]?.label ?? state
}

/** One-line description of a state; empty for a state this app does not know. */
export function stateDescription(locale: Locale, state: string): string {
  return (processStateCopy[locale] as Readonly<Record<string, { description: string }>>)[state]?.description ?? ''
}

/** Notes the backend writes itself, as stored; `process.go` and migration 00003 own the English text. */
const systemNotes: Readonly<Record<string, Readonly<Record<Locale, string>>>> = {
  'Completed automatically: test results were recorded': {
    en: 'Completed automatically: test results were recorded', th: 'เสร็จสิ้นอัตโนมัติ: บันทึกผลการทดสอบแล้ว',
  },
  'Backfilled from existing status': {
    en: 'Added from the status the sample already had', th: 'เพิ่มจากสถานะเดิมของตัวอย่าง',
  },
}

/** A step's note: the backend's own notes are localized, what a person typed is shown as is. */
export function noteText(locale: Locale, note: string): string {
  return systemNotes[note]?.[locale] ?? note
}

export function fillCopy(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match)
}
