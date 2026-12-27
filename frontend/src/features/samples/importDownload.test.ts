import { expect, it } from 'vitest'
import { failureReportCsv } from './importDownload'

it('writes BOM, source columns, and quoted spreadsheet-safe diagnostics', () => {
  const result = failureReportCsv([
    { row_number: 2, import_error: '=1+1', sample_id: 'รหัส', code: 'INVALID_DATE',
      raw_row: { row_number: '17', province: 'ปทุม,ธานี', date: '1"2\n3', 'source_row_number': 'source', sample_id: '001' } },
    { row_number: 3, import_error: 'invalid', sample_id: 'other', code: 'INVALID_TEXT',
      raw_row: JSON.parse('{"date":"\u0009@SUM(A1)","province":"Bangkok","__proto__":"text"}'.replace('\u0009', '\\t')) },
  ], 'en')
  expect(result).toMatch(/^\uFEFF"row_number","import_error","failure_code","reported_sample_id"/)
  expect(result).toContain('"source_row_number","sample_id","source_source_row_number"')
  expect(result).toContain('"ปทุม,ธานี"')
  expect(result).toContain('"1""2\n3"')
  expect(result).toContain('"\'=1+1"')
  expect(result).toContain('"\'\t@SUM(A1)"')
  expect(result).toContain('"text"')
})

it('writes a rectangular report with CRLF, exact IDs, and formula prefixes only at the start of a cell', () => {
  const report = failureReportCsv([
    { row_number: 2, import_error: 'Missing', sample_id: 'LAB-001', code: 'MISSING', raw_row: { AFB1: '  +12', Province: 'Bangkok' } },
    { row_number: 3, import_error: 'Invalid', sample_id: 'LAB-002', code: 'INVALID', raw_row: { AFB1: '1+2' } },
  ], 'en')
  expect(report).toBe([
    '\uFEFF"row_number","import_error","failure_code","reported_sample_id","AFB1","Province"',
    '"2","Missing","MISSING","LAB-001","\'  +12","Bangkok"',
    '"3","Invalid","INVALID","LAB-002","1+2",""',
    '',
  ].join('\r\n'))
})

it('puts the same localized reason the page shows into import_error', () => {
  const rows = [{
    row_number: 2, sample_id: 'LAB-1', code: 'INVALID_DATE', import_error: 'collection_date "yesterday" must match YYYY-MM-DD',
    field: 'collection_date', value: 'yesterday', expected: ['2023-05-04'], raw_row: { collection_date: 'yesterday' },
  }]
  expect(failureReportCsv(rows, 'th')).toContain('collection_date มีค่า ""yesterday"" กรอกวันที่เต็มแบบ 2023-05-04 หรือเว้นว่างถ้าไม่ทราบ')
  expect(failureReportCsv(rows, 'en')).toContain('collection_date has ""yesterday"". Write the full date like 2023-05-04, or leave the cell empty if you do not know it.')
  expect(failureReportCsv([{ row_number: 3, sample_id: 'X', code: 'UNKNOWN', import_error: 'server text', raw_row: {} }], 'th'))
    .toContain('"server text"')
})
