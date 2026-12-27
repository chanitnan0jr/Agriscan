import { expect, it } from 'vitest'
import { failureReason } from './importReason'
import type { FailedRow } from './importApi'

const base = { row_number: 2, sample_id: 'LAB-1', import_error: 'server text', raw_row: {} }

function row(partial: Partial<FailedRow> & Pick<FailedRow, 'code'>): FailedRow {
  return { ...base, ...partial }
}

it('falls back to the server text when the code is unknown or the stored row has no details', () => {
  expect(failureReason(row({ code: 'REQUIRED', import_error: 'ID required' }), 'th')).toBe('ID required')
  expect(failureReason(row({ code: 'INVALID_DATE', import_error: 'Date not valid' }), 'th')).toBe('Date not valid')
  expect(failureReason(row({ code: 'INVALID_DATE', field: 'collection_date', import_error: 'Date not valid' }), 'en')).toBe('Date not valid')
})

it('names the column, the value and the fix for every parser code in Thai and English', () => {
  const cases: { row: FailedRow; en: string; th: string }[] = [
    {
      row: row({ code: 'INVALID_DATE', field: 'collection_date', value: 'yesterday' }),
      en: 'collection_date has "yesterday". Write the full date like 2023-05-04, or leave the cell empty if you do not know it.',
      th: 'collection_date มีค่า "yesterday" กรอกวันที่เต็มแบบ 2023-05-04 หรือเว้นว่างถ้าไม่ทราบ',
    },
    {
      row: row({ code: 'INVALID_ENUM', field: 'purpose', value: '-', expected: ['research', 'customer'] }),
      en: 'purpose has "-". Use research (Research) or customer (Customer).',
      th: 'purpose มีค่า "-" ใช้ research (งานวิจัย) หรือ customer (ลูกค้า)',
    },
    {
      row: row({ code: 'INVALID_ENUM', field: 'sample_type', value: 'farm', expected: ['field', 'market', 'storage', 'export'] }),
      en: 'sample_type has "farm". Use field (Field), market (Market), storage (Storage) or export (Export).',
      th: 'sample_type มีค่า "farm" ใช้ field (แปลงเพาะปลูก), market (ตลาด), storage (คลังเก็บ) หรือ export (ส่งออก)',
    },
    {
      row: row({ code: 'INVALID_ENUM', field: 'food_feed_type', value: 'drink', expected: ['food', 'feed'] }),
      en: 'food_feed_type has "drink". Use food (Food) or feed (Animal feed).',
      th: 'food_feed_type มีค่า "drink" ใช้ food (อาหาร) หรือ feed (อาหารสัตว์)',
    },
    {
      row: row({ code: 'INVALID_ENUM', field: 'province', value: 'Atlantis' }),
      en: 'province has "Atlantis". Use a Thai or English province name.',
      th: 'province มีค่า "Atlantis" ใช้ชื่อจังหวัดภาษาไทยหรืออังกฤษ',
    },
    {
      row: row({ code: 'INVALID_TOXIN_VALUE', field: 'AFB1', value: 'N/A', expected: ['number', '<LOD', 'ND'] }),
      en: 'AFB1 has "N/A". Use a number, <LOD or ND. If this sample was not tested for it, import the sample in a separate file without this column.',
      th: 'AFB1 มีค่า "N/A" ใช้ตัวเลข, <LOD หรือ ND หากตัวอย่างนี้ไม่ได้ตรวจสารนี้ ให้แยกไปนำเข้าอีกไฟล์ที่ไม่มีคอลัมน์นี้',
    },
    {
      row: row({ code: 'REGION_MISMATCH', field: 'region', value: 'Southern', expected: ['Northern'] }),
      en: 'region has "Southern", but the province is in the Northern region. Correct the region or the province, or leave the region empty.',
      th: 'region มีค่า "Southern" แต่จังหวัดนี้อยู่ในภาคเหนือ (Northern) แก้ภูมิภาคหรือจังหวัดให้ตรงกัน หรือเว้นภูมิภาคว่าง',
    },
    {
      row: row({ code: 'MISSING_REQUIRED_FIELD', field: 'sub_type' }),
      en: 'sub_type is empty. Enter a value.',
      th: 'sub_type ว่าง กรอกค่าในช่องนี้',
    },
    {
      row: row({ code: 'DUPLICATE_IN_FILE', field: 'sample_id', value: 'LAB-1', expected: ['2'] }),
      en: 'sample_id "LAB-1" is already in row 2. Keep one row for this ID.',
      th: 'sample_id "LAB-1" ซ้ำกับแถว 2 เก็บรหัสนี้ไว้เพียงแถวเดียว',
    },
    {
      row: row({ code: 'VALIDATION_ERROR', field: 'sample_id', value: 'x'.repeat(65), expected: ['64'] }),
      en: 'sample_id is longer than 64 characters. Shorten the value.',
      th: 'sample_id ยาวเกิน 64 ตัวอักษร ลดความยาวของค่านี้',
    },
    {
      row: row({ code: 'RESERVED_SAMPLE_ID', field: 'sample_id', value: 'TEST-1' }),
      en: 'sample_id "TEST-1" starts with TEST-, which is reserved. Use another ID.',
      th: 'sample_id "TEST-1" ขึ้นต้นด้วย TEST- ซึ่งสงวนไว้ ใช้รหัสอื่น',
    },
    {
      row: row({ code: 'INVALID_COLUMN_COUNT', value: '1', expected: ['2'] }),
      en: 'Cells in this row: 1. Columns in the header: 2. Put double quotes around a value that contains a comma.',
      th: 'แถวนี้มี 1 ช่อง แต่หัวตารางมี 2 ช่อง ค่าที่มีเครื่องหมายจุลภาคต้องอยู่ในเครื่องหมายคำพูด',
    },
    {
      row: row({ code: 'INVALID_TEXT', field: 'sample_id' }),
      en: 'sample_id is not readable text. Save the file as CSV UTF-8 or Excel.',
      th: 'sample_id ไม่ใช่ข้อความที่อ่านได้ บันทึกไฟล์เป็น CSV UTF-8 หรือ Excel',
    },
    {
      row: row({ code: 'NO_UPDATABLE_FIELDS' }),
      en: 'This update file has no screening_result or toxin column. Add one of those columns.',
      th: 'ไฟล์อัปเดตนี้ไม่มี screening_result หรือคอลัมน์สารพิษ เพิ่มคอลัมน์ใดคอลัมน์หนึ่ง',
    },
    {
      row: row({ code: 'SCOPE_FORBIDDEN', field: 'sample_id', value: 'LAB-1' }),
      en: 'sample_id "LAB-1" was recorded by another account. You can change only samples you recorded.',
      th: 'sample_id "LAB-1" บันทึกโดยบัญชีอื่น คุณแก้ได้เฉพาะตัวอย่างที่คุณบันทึกเอง',
    },
    {
      row: row({ code: 'DUPLICATE_REQUIRES_CONFIRMATION', field: 'sample_id', value: 'LAB-1' }),
      en: 'sample_id "LAB-1" was added or deleted after the file was checked. Check the file again.',
      th: 'sample_id "LAB-1" ถูกเพิ่มหรือลบหลังตรวจไฟล์ ตรวจไฟล์อีกครั้ง',
    },
    {
      row: row({ code: 'INTERNAL_ERROR' }),
      en: 'This row could not be saved. Try importing it again.',
      th: 'บันทึกแถวนี้ไม่สำเร็จ ลองนำเข้าอีกครั้ง',
    },
  ]
  for (const item of cases) {
    expect(failureReason(item.row, 'en')).toBe(item.en)
    expect(failureReason(item.row, 'th')).toBe(item.th)
  }
})

it('cuts a long value in the text and lists remaining choices with the file value first', () => {
  const long = 'ก'.repeat(90)
  const text = failureReason(row({ code: 'INVALID_DATE', field: 'collection_date', value: long }), 'en')
  expect(text).toContain('"' + 'ก'.repeat(80) + '…"')
  expect(text).not.toContain(long)
  const whole = 'ก'.repeat(80)
  expect(failureReason(row({ code: 'INVALID_DATE', field: 'collection_date', value: whole }), 'en')).toContain('"' + whole + '"')
  expect(failureReason(row({
    code: 'INVALID_ENUM', field: 'processing_type', value: 'wet', expected: ['raw', 'dried', 'milled', 'processed', 'fermented'],
  }), 'en')).toBe('processing_type has "wet". Use raw (Raw), dried (Dried), milled (Milled), processed (Processed) or fermented (Fermented).')
  expect(failureReason(row({
    code: 'INVALID_ENUM', field: 'screening_result', value: 'maybe', expected: ['positive', 'negative'],
  }), 'th')).toBe('screening_result มีค่า "maybe" ใช้ positive (ผลบวก) หรือ negative (ผลลบ)')
  expect(failureReason(row({ code: 'INVALID_ENUM', field: 'purpose', value: 'x', expected: ['research'] }), 'en'))
    .toBe('purpose has "x". Use research (Research).')
  expect(failureReason(row({ code: 'REGION_MISMATCH', field: 'region', value: 'East', expected: ['Nowhere'] }), 'en'))
    .toBe('region has "East", but the province is in the Nowhere region. Correct the region or the province, or leave the region empty.')
  expect(failureReason(row({ code: 'INVALID_COLUMN_COUNT' }), 'en')).toBe('server text')
  expect(failureReason(row({ code: 'DUPLICATE_IN_FILE', field: 'sample_id', value: 'LAB-1' }), 'en')).toBe('server text')
  expect(failureReason(row({ code: 'VALIDATION_ERROR', field: 'district', value: 'too-long' }), 'en')).toBe('server text')
  expect(failureReason(row({ code: 'INVALID_ENUM', field: 'purpose', value: 'x' }), 'en')).toBe('server text')
  expect(failureReason(row({ code: 'INVALID_ENUM', field: 'note', value: 'x', expected: ['a'] }), 'en')).toBe('note has "x". Use a.')
  expect(failureReason(row({ code: 'MISSING_REQUIRED_FIELD' }), 'en')).toBe('server text')
  for (const code of ['INVALID_ENUM', 'REGION_MISMATCH', 'DUPLICATE_IN_FILE', 'INVALID_COLUMN_COUNT']) {
    expect(failureReason(row({ code, field: 'region', expected: ['2'] }), 'en')).toBe('server text')
  }
  expect(failureReason(row({ code: 'REGION_MISMATCH', value: 'East', expected: ['Central'] }), 'en')).toBe('server text')
  expect(failureReason(row({ code: 'INVALID_TOXIN_VALUE', field: 'AFB1' }), 'en')).toBe('server text')
  expect(failureReason(row({ code: 'REGION_MISMATCH', field: 'region', value: 'East' }), 'en')).toBe('server text')
  expect(failureReason(row({ code: 'RESERVED_SAMPLE_ID', field: 'sample_id' }), 'en')).toBe('server text')
  expect(failureReason(row({ code: 'INVALID_TEXT' }), 'en')).toBe('server text')
  expect(failureReason(row({ code: 'SCOPE_FORBIDDEN', field: 'sample_id' }), 'en')).toBe('server text')
  expect(failureReason(row({ code: 'DUPLICATE_REQUIRES_CONFIRMATION', field: 'sample_id' }), 'en')).toBe('server text')
  expect(failureReason(row({ code: 'INVALID_ENUM', value: 'x', expected: ['research'] }), 'en')).toBe('server text')
  expect(failureReason(row({ code: 'INVALID_ENUM', field: 'food_feed_type', value: 'drink', expected: ['meal'] }), 'en'))
    .toBe('food_feed_type has "drink". Use meal.')
  expect(failureReason(row({ code: 'INVALID_ENUM', field: 'purpose', value: 'x', expected: ['other'] }), 'en'))
    .toBe('purpose has "x". Use other.')
})

it('shows a cell as the file has it, even when it looks like a placeholder', () => {
  expect(failureReason(row({ code: 'INVALID_ENUM', field: 'purpose', value: "{choices} $& $'", expected: ['research'] }), 'en'))
    .toBe('purpose has "{choices} $& $\'". Use research (Research).')
})
