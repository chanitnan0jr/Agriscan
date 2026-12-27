import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { LocaleContext } from '../../shared/i18n/locale'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { ImportFailures, ImportIDs } from './ImportReport'
import { saveSampleFile } from './samplesApi'

vi.mock('./samplesApi', () => ({ saveSampleFile: vi.fn() }))

const ids = Array.from({ length: 26 }, (_, i) => 'Sample ' + (i + 1))
const rows = ids.map((sample_id, i) => ({ row_number: i + 2, sample_id, code: 'INVALID_DATE', import_error: 'Date not valid', raw_row: {} }))

it('pages duplicate IDs and error rows separately without changing the report', async () => {
  const user = userEvent.setup()
  render(<LocaleProvider><ImportIDs ids={ids} label="Duplicate IDs" /><ImportFailures rows={rows} /></LocaleProvider>)
  expect(screen.queryByText('Sample 26')).toBeNull()
  expect(screen.getAllByText('1 / 2')).toHaveLength(2)
  for (const previous of screen.getAllByRole('button', { name: 'Previous' })) expect(previous).toBeDisabled()

  const idsList = screen.getByRole('list', { name: 'Duplicate IDs' })
  const [idsNext, errorsNext] = screen.getAllByRole('button', { name: 'Next' })
  if (!idsNext || !errorsNext) throw new Error('Expected two independent pagers')
  await user.click(idsNext)
  expect(within(idsList).getByText('Sample 26')).toBeVisible()
  expect(within(idsList).queryByText('Sample 1')).toBeNull()
  expect(screen.getAllByRole('button', { name: 'Next' })[0]).toBeDisabled()

  await user.click(errorsNext)
  const table = screen.getByRole('table')
  expect(within(table).getByRole('cell', { name: 'Sample 26' })).toBeVisible()
  expect(within(table).queryByRole('cell', { name: 'Sample 1' })).toBeNull()

  await user.click(screen.getAllByRole('button', { name: 'Previous' })[0] ?? idsNext)
  expect(screen.getAllByText('Sample 26')).toHaveLength(1)
  expect(within(idsList).getByText('Sample 1')).toBeVisible()

  await user.click(screen.getByRole('button', { name: 'Download error report (CSV)' }))
  const call = vi.mocked(saveSampleFile).mock.calls[0]
  if (!call) throw new Error('saveSampleFile was not called')
  const [csv, filename] = call
  expect(csv).toBeInstanceOf(Blob)
  expect(csv.size).toBeGreaterThan(0)
  expect(csv.type).toBe('text/csv;charset=utf-8')
  expect(filename).toBe('agriscan-import-errors.csv')
})

it('renders a single full page of IDs without pagination controls', () => {
  const page = Array.from({ length: 25 }, (_, i) => 'Sample ' + (i + 1))
  render(<LocaleProvider><ImportIDs ids={page} label="Duplicate IDs" /></LocaleProvider>)
  expect(screen.getByText('Sample 25')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Next' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Previous' })).toBeNull()
})

it('renders nothing when there are no issues and shows a dash for a missing ID', () => {
  const { rerender, container } = render(<LocaleProvider><ImportIDs ids={[]} label="IDs" /><ImportFailures rows={[]} /></LocaleProvider>)
  expect(container).toBeEmptyDOMElement()
  expect(screen.queryByRole('table')).toBeNull()
  rerender(<LocaleProvider><ImportFailures rows={[{ row_number: 2, sample_id: '', code: 'REQUIRED', import_error: 'ID required', raw_row: {} }]} /></LocaleProvider>)
  expect(screen.getByRole('cell', { name: '—' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Next' })).toBeNull()
})

it('shows a Thai fix for a detailed row, keeps the server text for an old row, and writes the same text into the CSV', async () => {
  const user = userEvent.setup()
  const detailed = {
    row_number: 4, sample_id: 'LAB-4', code: 'INVALID_TOXIN_VALUE', import_error: 'invalid AFB1 concentration "N/A"',
    field: 'AFB1', value: 'N/A', expected: ['number', '<LOD', 'ND'], raw_row: { AFB1: 'N/A' },
  }
  const stored = { row_number: 5, sample_id: 'LAB-5', code: 'INVALID_DATE', import_error: 'Date not valid', raw_row: {} }
  render(<LocaleContext value={{ locale: 'th', setLocale: () => undefined }}><ImportFailures rows={[detailed, stored]} /></LocaleContext>)
  expect(screen.getByRole('cell', { name: 'AFB1 มีค่า "N/A" ใช้ตัวเลข, <LOD หรือ ND หากตัวอย่างนี้ไม่ได้ตรวจสารนี้ ให้แยกไปนำเข้าอีกไฟล์ที่ไม่มีคอลัมน์นี้' })).toBeVisible()
  expect(screen.getByRole('cell', { name: 'Date not valid' })).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'ดาวน์โหลดรายงานข้อผิดพลาด (CSV)' }))
  const call = vi.mocked(saveSampleFile).mock.calls[0]
  if (!call) throw new Error('saveSampleFile was not called')
  const csv = await call[0].text()
  expect(csv).toContain('AFB1 มีค่า ""N/A"" ใช้ตัวเลข, <LOD หรือ ND หากตัวอย่างนี้ไม่ได้ตรวจสารนี้ ให้แยกไปนำเข้าอีกไฟล์ที่ไม่มีคอลัมน์นี้')
  expect(csv).toContain('Date not valid')
})
