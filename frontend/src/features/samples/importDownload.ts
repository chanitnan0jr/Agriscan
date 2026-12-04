import type { FailedRow } from './importApi'

export function saveImportFile(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  try {
    anchor.click()
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

function csvCell(value: string) {
  const safe = /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/u.test(value) ? "'" + value : value
  return '"' + safe.replaceAll('"', '""') + '"'
}

const diagnosticColumns = ['row_number', 'import_error', 'failure_code', 'reported_sample_id']

export function failureReportCsv(rows: readonly FailedRow[]) {
  const columns = new Set<string>()
  for (const row of rows) {
    for (const name of Object.keys(row.raw_row)) columns.add(name)
  }
  const names = [...columns].sort()
  const usedNames = new Set(diagnosticColumns)
  const sourceHeaders = names.map((name) => {
    let unique = name
    while (usedNames.has(unique)) unique = 'source_' + unique
    usedNames.add(unique)
    return unique
  })
  const lines = [[...diagnosticColumns, ...sourceHeaders].map(csvCell).join(',')]
  for (const row of rows) {
    const info = [String(row.row_number), row.import_error, row.code, row.sample_id]
    lines.push([...info, ...names.map(name => Object.hasOwn(row.raw_row, name) ? String(row.raw_row[name]) : '')].map(csvCell).join(','))
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n'
}
