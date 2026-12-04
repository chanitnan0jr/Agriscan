import { expect, it, vi } from 'vitest'
import { failureReportCsv, saveImportFile } from './importDownload'

it('writes BOM, source columns, and quoted spreadsheet-safe diagnostics', () => {
  const result = failureReportCsv([
    { row_number: 2, import_error: '=1+1', sample_id: 'รหัส', code: 'INVALID_DATE',
      raw_row: { row_number: '17', province: 'ปทุม,ธานี', date: '1"2\n3', 'source_row_number': 'source', sample_id: '001' } },
    { row_number: 3, import_error: 'invalid', sample_id: 'other', code: 'INVALID_TEXT',
      raw_row: JSON.parse('{"date":"\u0009@SUM(A1)","province":"Bangkok","__proto__":"text"}'.replace('\u0009', '\\t')) },
  ])
  expect(result).toMatch(/^\uFEFF"row_number","import_error","failure_code","reported_sample_id"/)
  expect(result).toContain('"source_row_number","sample_id","source_source_row_number"')
  expect(result).toContain('"ปทุม,ธานี"')
  expect(result).toContain('"1""2\n3"')
  expect(result).toContain('"\'=1+1"')
  expect(result).toContain('"\'\t@SUM(A1)"')
  expect(result).toContain('"text"')
})

it('starts the download and revokes the object URL afterwards', () => {
  vi.useFakeTimers()
  const create = vi.fn(() => 'blob:1')
  const revoke = vi.fn()
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    expect(this.download).toBe('report.csv')
    expect(this.href).toBe('blob:1')
  })
  vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: create, revokeObjectURL: revoke }))
  try {
    const blob = new Blob(['example'])
    saveImportFile(blob, 'report.csv')
    expect(create).toHaveBeenCalledWith(blob)
    expect(click).toHaveBeenCalledTimes(1)
    expect(revoke).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(revoke).toHaveBeenCalledWith('blob:1')
  } finally {
    click.mockRestore()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

it('writes a rectangular report with CRLF, exact IDs, and formula prefixes only at the start of a cell', () => {
  const report = failureReportCsv([
    { row_number: 2, import_error: 'Missing', sample_id: 'LAB-001', code: 'MISSING', raw_row: { AFB1: '  +12', Province: 'Bangkok' } },
    { row_number: 3, import_error: 'Invalid', sample_id: 'LAB-002', code: 'INVALID', raw_row: { AFB1: '1+2' } },
  ])
  expect(report).toBe([
    '\uFEFF"row_number","import_error","failure_code","reported_sample_id","AFB1","Province"',
    '"2","Missing","MISSING","LAB-001","\'  +12","Bangkok"',
    '"3","Invalid","INVALID","LAB-002","1+2",""',
    '',
  ].join('\r\n'))
})
