import type { Locale } from '../../shared/i18n/locale'
import { noteText, processStateCopy, stateLabel } from '../../shared/i18n/sampleLabels'

export { noteText, processStateCopy, stateLabel }

const en = {
  timelineTitle: 'Process timeline', timelineEmpty: 'No process steps have been recorded yet.', timelineLabel: 'Process steps',
  by: 'recorded by', performedBy: 'Performed by', testId: 'Test ID', notes: 'Notes', unknownActor: 'a removed account', current: 'Current step',
  approveTitle: 'Approve next step', approveIntro: 'Each step is approved by an administrator, one at a time and in order. Your account is recorded.',
  from: 'Current', to: 'Next', allDone: 'All process steps completed',
  testIdLabel: 'Test ID (optional)', performedByLabel: 'Performed by (optional)', performedByHint: 'Leave blank if you did this step yourself.', notesLabel: 'Notes (optional)', approve: 'Approve step',
  confirmTitle: 'Approve this step?', confirmBody: 'Move sample {id} to "{state}"? The step is recorded under your name.',
  confirm: 'Approve', approving: 'Approving…', cancel: 'Cancel',
  approved: 'Step approved: {state}.', takenBack: 'Step taken back: {state}.',
  orderTitle: 'The process moved on while you were looking.', orderBody: 'Only the next step can be approved. Reload to see the current step.',
  completeTitle: 'This sample is already completed.', completeBody: 'Reload to see the full timeline.',
  conflictTitle: 'Someone else changed this sample first.', conflictBody: 'Reload the latest version, then approve again if the step is still needed.',
  reload: 'Reload latest',
  denied: 'Only administrators can approve process steps.', missing: 'This sample no longer exists.', failed: 'Could not approve the step. Try again.',
  errGeneral: 'The step could not be approved. Check the fields and try again.',
  flaggedNote: 'This sample is flagged for review, so it keeps the Flagged status while its process steps advance.',
  takeBack: 'Take back "{step}"', takeBackTitle: 'Take back this step?',
  takeBackBody: 'Return sample {id} to "{state}"? Test results stay.',
  takeBackConfirm: 'Take back', takingBack: 'Taking back…', reasonLabel: 'Reason',
  startTitle: 'The first step cannot be taken back.', startBody: 'Reload to see the current step.',
  reverseOrderBody: 'Only the latest step can be taken back. Reload to see the current step.',
  reverseConflictBody: 'Reload the latest version, then take the step back again if it is still needed.',
  reverseDenied: 'Only administrators can take back a process step.', reverseFailed: 'Could not take back the step. Try again.',
  reverseErrGeneral: 'The step could not be taken back. Check the reason and try again.',
}

type ProcessCopy = { [Key in keyof typeof en]: string }

export const processCopy = {
  en,
  th: {
    timelineTitle: 'ขั้นตอนการดำเนินงาน', timelineEmpty: 'ยังไม่มีการบันทึกขั้นตอน', timelineLabel: 'ขั้นตอนการดำเนินงาน',
    by: 'บันทึกโดย', performedBy: 'ผู้ดำเนินการ', testId: 'รหัสการทดสอบ', notes: 'หมายเหตุ', unknownActor: 'บัญชีที่ถูกลบแล้ว', current: 'ขั้นตอนปัจจุบัน',
    approveTitle: 'อนุมัติขั้นตอนถัดไป', approveIntro: 'ผู้ดูแลระบบอนุมัติทีละขั้นตามลำดับ ระบบจะบันทึกบัญชีของคุณไว้',
    from: 'ปัจจุบัน', to: 'ถัดไป', allDone: 'ดำเนินการครบทุกขั้นตอนแล้ว',
    testIdLabel: 'รหัสการทดสอบ (ไม่บังคับ)', performedByLabel: 'ผู้ดำเนินการ (ไม่บังคับ)', performedByHint: 'เว้นว่างหากคุณทำขั้นตอนนี้เอง', notesLabel: 'หมายเหตุ (ไม่บังคับ)', approve: 'อนุมัติขั้นตอน',
    confirmTitle: 'อนุมัติขั้นตอนนี้หรือไม่', confirmBody: 'เลื่อนตัวอย่าง {id} ไปที่ "{state}" ใช่หรือไม่ ขั้นตอนจะถูกบันทึกในชื่อของคุณ',
    confirm: 'อนุมัติ', approving: 'กำลังอนุมัติ…', cancel: 'ยกเลิก',
    approved: 'อนุมัติขั้นตอนแล้ว: {state}', takenBack: 'ถอยขั้นตอนแล้ว: {state}',
    orderTitle: 'ขั้นตอนเปลี่ยนไปแล้วระหว่างที่คุณดูอยู่', orderBody: 'อนุมัติได้เฉพาะขั้นตอนถัดไป โหลดใหม่เพื่อดูขั้นตอนปัจจุบัน',
    completeTitle: 'ตัวอย่างนี้ดำเนินการเสร็จสิ้นแล้ว', completeBody: 'โหลดใหม่เพื่อดูไทม์ไลน์ทั้งหมด',
    conflictTitle: 'มีผู้อื่นแก้ไขตัวอย่างนี้ก่อนคุณ', conflictBody: 'โหลดเวอร์ชันล่าสุด แล้วอนุมัติอีกครั้งหากขั้นตอนนี้ยังจำเป็น',
    reload: 'โหลดเวอร์ชันล่าสุด',
    denied: 'เฉพาะผู้ดูแลระบบเท่านั้นที่อนุมัติขั้นตอนได้', missing: 'ไม่พบตัวอย่างนี้แล้ว', failed: 'อนุมัติขั้นตอนไม่สำเร็จ ลองอีกครั้ง',
    errGeneral: 'อนุมัติขั้นตอนไม่สำเร็จ ตรวจสอบช่องกรอกแล้วลองอีกครั้ง',
    flaggedNote: 'ตัวอย่างนี้ติดธงให้ตรวจสอบ จึงคงสถานะ "ต้องตรวจสอบ" แม้ขั้นตอนจะเดินหน้าต่อ',
    takeBack: 'ถอยขั้น "{step}"', takeBackTitle: 'ถอยขั้นตอนนี้หรือไม่',
    takeBackBody: 'คืนตัวอย่าง {id} ไปที่ "{state}" ใช่หรือไม่ ผลตรวจยังอยู่',
    takeBackConfirm: 'ถอยขั้น', takingBack: 'กำลังถอยขั้น…', reasonLabel: 'เหตุผล',
    startTitle: 'ถอยขั้นแรกไม่ได้', startBody: 'โหลดใหม่เพื่อดูขั้นตอนปัจจุบัน',
    reverseOrderBody: 'ถอยได้เฉพาะขั้นล่าสุด โหลดใหม่เพื่อดูขั้นตอนปัจจุบัน',
    reverseConflictBody: 'โหลดเวอร์ชันล่าสุด แล้วถอยขั้นอีกครั้งหากยังจำเป็น',
    reverseDenied: 'เฉพาะผู้ดูแลระบบเท่านั้นที่ถอยขั้นตอนได้', reverseFailed: 'ถอยขั้นตอนไม่สำเร็จ ลองอีกครั้ง',
    reverseErrGeneral: 'ถอยขั้นตอนไม่สำเร็จ ตรวจสอบเหตุผลแล้วลองอีกครั้ง',
  },
} satisfies Record<Locale, ProcessCopy>

/** One-line description of a state; empty for a state this app does not know. */
export function stateDescription(locale: Locale, state: string): string {
  return (processStateCopy[locale] as Readonly<Record<string, { description: string }>>)[state]?.description ?? ''
}
