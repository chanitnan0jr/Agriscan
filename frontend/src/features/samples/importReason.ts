import type { Locale } from '../../shared/i18n/locale'
import { choiceCopy, foodCopy, regionNames } from '../../shared/i18n/sampleLabels'
import type { FailedRow } from './importApi'

/** Long cells stay whole in the data; the reason text shows this many characters. */
export const shownValueLimit = 80

const copy = {
  en: {
    date: '{field} has "{value}". Write the full date like 2023-05-04, or leave the cell empty if you do not know it.',
    choice: '{field} has "{value}". Use {choices}.',
    province: '{field} has "{value}". Use a Thai or English province name.',
    toxin: '{field} has "{value}". Use a number, <LOD or ND. If this sample was not tested for it, import the sample in a separate file without this column.',
    region: '{field} has "{value}", but the province is in the {region} region. Correct the region or the province, or leave the region empty.',
    missing: '{field} is empty. Enter a value.',
    duplicate: 'sample_id "{value}" is already in row {row}. Keep one row for this ID.',
    tooLong: '{field} is longer than {limit} characters. Shorten the value.',
    reserved: 'sample_id "{value}" starts with TEST-, which is reserved. Use another ID.',
    columns: 'Cells in this row: {value}. Columns in the header: {expected}. Put double quotes around a value that contains a comma.',
    text: '{field} is not readable text. Save the file as CSV UTF-8 or Excel.',
    updatable: 'This update file has no screening_result or toxin column. Add one of those columns.',
    scope: 'sample_id "{value}" was recorded by another account. You can change only samples you recorded.',
    confirm: 'sample_id "{value}" was added or deleted after the file was checked. Check the file again.',
    internal: 'This row could not be saved. Try importing it again.',
    or: 'or',
  },
  th: {
    date: '{field} มีค่า "{value}" กรอกวันที่เต็มแบบ 2023-05-04 หรือเว้นว่างถ้าไม่ทราบ',
    choice: '{field} มีค่า "{value}" ใช้ {choices}',
    province: '{field} มีค่า "{value}" ใช้ชื่อจังหวัดภาษาไทยหรืออังกฤษ',
    toxin: '{field} มีค่า "{value}" ใช้ตัวเลข, <LOD หรือ ND หากตัวอย่างนี้ไม่ได้ตรวจสารนี้ ให้แยกไปนำเข้าอีกไฟล์ที่ไม่มีคอลัมน์นี้',
    region: '{field} มีค่า "{value}" แต่จังหวัดนี้อยู่ใน{region} แก้ภูมิภาคหรือจังหวัดให้ตรงกัน หรือเว้นภูมิภาคว่าง',
    missing: '{field} ว่าง กรอกค่าในช่องนี้',
    duplicate: 'sample_id "{value}" ซ้ำกับแถว {row} เก็บรหัสนี้ไว้เพียงแถวเดียว',
    tooLong: '{field} ยาวเกิน {limit} ตัวอักษร ลดความยาวของค่านี้',
    reserved: 'sample_id "{value}" ขึ้นต้นด้วย TEST- ซึ่งสงวนไว้ ใช้รหัสอื่น',
    columns: 'แถวนี้มี {value} ช่อง แต่หัวตารางมี {expected} ช่อง ค่าที่มีเครื่องหมายจุลภาคต้องอยู่ในเครื่องหมายคำพูด',
    text: '{field} ไม่ใช่ข้อความที่อ่านได้ บันทึกไฟล์เป็น CSV UTF-8 หรือ Excel',
    updatable: 'ไฟล์อัปเดตนี้ไม่มี screening_result หรือคอลัมน์สารพิษ เพิ่มคอลัมน์ใดคอลัมน์หนึ่ง',
    scope: 'sample_id "{value}" บันทึกโดยบัญชีอื่น คุณแก้ได้เฉพาะตัวอย่างที่คุณบันทึกเอง',
    confirm: 'sample_id "{value}" ถูกเพิ่มหรือลบหลังตรวจไฟล์ ตรวจไฟล์อีกครั้ง',
    internal: 'บันทึกแถวนี้ไม่สำเร็จ ลองนำเข้าอีกครั้ง',
    or: 'หรือ',
  },
} as const satisfies Record<Locale, Record<string, string>>

/** Fills each {name} once, so braces or `$&` inside a cell stay as the file has them. */
function fill(template: string, values: Record<string, string>) {
  return template.split(/\{(\w+)\}/).map((part, index) => index % 2 ? values[part] : part).join('')
}

function shown(value: string) {
  const chars = Array.from(value)
  return chars.length > shownValueLimit ? chars.slice(0, shownValueLimit).join('') + '…' : value
}

function joinChoices(items: readonly string[], locale: Locale) {
  const others = items.slice(0, -1).join(', ')
  const last = String(items.at(-1))
  return others ? others + ' ' + copy[locale].or + ' ' + last : last
}

function choiceLabel(field: string, value: string, locale: Locale) {
  if (field === 'food_feed_type') {
    const labels: Readonly<Record<string, string>> = foodCopy[locale]
    const label = labels[value]
    return label ? value + ' (' + label + ')' : value
  }
  if (field === 'purpose' || field === 'sample_type' || field === 'processing_type' || field === 'screening_result') {
    const labels: Readonly<Record<string, string>> = choiceCopy[locale][field]
    const label = labels[value]
    return label ? value + ' (' + label + ')' : value
  }
  return value
}

function regionLabel(value: string, locale: Locale) {
  const labels: Readonly<Record<string, string>> = regionNames[locale]
  return labels[value] ?? value
}

/** The reason shown on the page and written into the CSV, in the language of the page. */
export function failureReason(row: FailedRow, locale: Locale): string {
  const t = copy[locale]
  const field = row.field ?? ''
  const value = shown(row.value ?? '')
  const expected = row.expected ?? []
  switch (row.code) {
    case 'INVALID_DATE':
      return field && row.value !== undefined ? fill(t.date, { field, value }) : row.import_error
    case 'INVALID_ENUM':
      if (!field || row.value === undefined) return row.import_error
      if (field === 'province') return fill(t.province, { field, value })
      if (!expected.length) return row.import_error
      return fill(t.choice, { field, value, choices: joinChoices(expected.map(item => choiceLabel(field, item, locale)), locale) })
    case 'INVALID_TOXIN_VALUE':
      return field && row.value !== undefined ? fill(t.toxin, { field, value }) : row.import_error
    case 'REGION_MISMATCH':
      return field && row.value !== undefined && expected[0]
        ? fill(t.region, { field, value, region: regionLabel(expected[0], locale) })
        : row.import_error
    case 'MISSING_REQUIRED_FIELD':
      return field ? fill(t.missing, { field }) : row.import_error
    case 'DUPLICATE_IN_FILE':
      return row.value !== undefined && expected[0] ? fill(t.duplicate, { value, row: expected[0] }) : row.import_error
    case 'VALIDATION_ERROR':
      return field && expected[0] ? fill(t.tooLong, { field, limit: expected[0] }) : row.import_error
    case 'RESERVED_SAMPLE_ID':
      return row.value !== undefined ? fill(t.reserved, { value }) : row.import_error
    case 'INVALID_COLUMN_COUNT':
      return row.value !== undefined && expected[0]
        ? fill(t.columns, { value: row.value, expected: expected[0] })
        : row.import_error
    case 'INVALID_TEXT':
      return field ? fill(t.text, { field }) : row.import_error
    case 'NO_UPDATABLE_FIELDS':
      return t.updatable
    case 'SCOPE_FORBIDDEN':
      return row.value !== undefined ? fill(t.scope, { value }) : row.import_error
    case 'DUPLICATE_REQUIRES_CONFIRMATION':
      return row.value !== undefined ? fill(t.confirm, { value }) : row.import_error
    case 'INTERNAL_ERROR':
      return t.internal
    default:
      return row.import_error
  }
}
