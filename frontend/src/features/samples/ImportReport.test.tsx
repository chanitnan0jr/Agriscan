import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { ImportCounts, ImportFailures, ImportIDs } from './ImportReport'
import { saveImportFile } from './importDownload'

vi.mock('./importDownload', async (importOriginal) => ({
  ...await importOriginal<typeof import('./importDownload')>(),
  saveImportFile: vi.fn(),
}))

const ids = Array.from({ length: 26 }, (_, i) => 'Sample ' + (i + 1))
const rows = ids.map((sample_id, i) => ({ row_number: i + 2, sample_id, code: 'INVALID_DATE', import_error: 'Date not valid', raw_row: {} }))

it('pages duplicate IDs and error rows separately without changing the report', async () => {
  const user = userEvent.setup()
  render(<LocaleProvider><ImportIDs ids={ids} label="Duplicate IDs" /><ImportFailures rows={rows} /></LocaleProvider>)
  expect(screen.queryByText('Sample 26')).toBeNull()
  const [idsNext, errorsNext] = screen.getAllByRole('button', { name: 'Next' })
  if (!idsNext || !errorsNext) throw new Error('Expected two independent pagers')
  await user.click(idsNext)
  expect(screen.getByText('Sample 26')).toBeVisible()
  await user.click(errorsNext)
  expect(screen.getByRole('cell', { name: 'Sample 26' })).toBeVisible()
  await user.click(screen.getAllByRole('button', { name: 'Previous' })[0] ?? idsNext)
  expect(screen.getAllByText('Sample 26')).toHaveLength(1)
  await user.click(screen.getByRole('button', { name: 'Download error report (CSV)' }))
  expect(saveImportFile).toHaveBeenCalledWith(expect.any(Blob), 'agriscan-import-errors.csv')
})

it('renders only the counts when there are no issues', () => {

  const { rerender } = render(<LocaleProvider><ImportCounts counts={[[ 'Read', 2 ]]} /><ImportIDs ids={[]} label="IDs" /><ImportFailures rows={[]} /></LocaleProvider>)

  expect(screen.getByText('Read')).toBeVisible()
  expect(screen.getByText('2')).toBeVisible()
  expect(screen.queryByRole('table')).toBeNull()
  rerender(<LocaleProvider><ImportFailures rows={[{ row_number: 2, sample_id: '', code: 'REQUIRED', import_error: 'ID required', raw_row: {} }]} /></LocaleProvider>)
  expect(screen.getByRole('cell', { name: '—' })).toBeVisible()
})
