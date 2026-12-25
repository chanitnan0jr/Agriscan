import { render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import { ProcessTimeline } from './ProcessTimeline'
import type { ProcessLog } from './samplesApi'

const logs: ProcessLog[] = [
  { state: 'registered', test_id: '', notes: '', conducted_by: 'Dr Somchai', performed_by: '', created_at: '2026-05-01T03:00:00Z' },
  { state: 'preparing', test_id: 'T-0042', notes: 'Milled\nsecond pass', conducted_by: null, performed_by: 'Khun Nok', created_at: '2026-05-02T17:30:00Z' },
]

function show(entries: readonly ProcessLog[], { locale = 'en', flagged = false }: { locale?: Locale; flagged?: boolean } = {}) {
  render(<LocaleContext value={{ locale, setLocale: () => undefined }}><ProcessTimeline logs={entries} flagged={flagged} /></LocaleContext>)
}

it('lists every step in order with label, description, time in Bangkok, who recorded it, who did it, test id and notes', () => {
  show(logs)
  expect(screen.getByRole('heading', { level: 2, name: 'Process timeline' })).toBeVisible()
  const steps = within(screen.getByRole('list', { name: 'Process steps' })).getAllByRole('listitem')
  expect(steps).toHaveLength(2)
  expect(steps[0]).toHaveTextContent('Registered')
  expect(steps[0]).toHaveTextContent('Raw sample received')
  expect(steps[0]).toHaveTextContent('01/05/2026 10:00 · recorded by Dr Somchai')
  expect(within(steps[0] as HTMLElement).queryByText(/Test ID/)).not.toBeInTheDocument()
  expect(within(steps[0] as HTMLElement).queryByText(/Notes/)).not.toBeInTheDocument()
  expect(within(steps[0] as HTMLElement).queryByText(/Performed by/)).not.toBeInTheDocument()
  expect(steps[1]).toHaveTextContent('Preparing')
  expect(steps[1]).toHaveTextContent('Researcher preparing sample for test')
  expect(steps[1]).toHaveTextContent('03/05/2026 00:30')
  expect(within(steps[1] as HTMLElement).getByText('T-0042')).toHaveClass('font-mono')
  expect(steps[1]).toHaveTextContent('Performed by: Khun Nok')
  expect(steps[1]).toHaveTextContent('Notes: Milled second pass')
  expect(within(steps[1] as HTMLElement).getByText('Milled', { exact: false })).toHaveClass('process-step-extra')
})

it('shows a machine-readable time and marks only the newest step as current', () => {
  show(logs)
  const steps = screen.getAllByRole('listitem')
  expect(steps[0]).not.toHaveAttribute('aria-current')
  expect(steps[1]).toHaveAttribute('aria-current', 'step')
  expect(within(steps[0] as HTMLElement).queryByText('Current step')).not.toBeInTheDocument()
  expect(within(steps[1] as HTMLElement).getByText('Current step')).toBeVisible()
  expect(steps[1]?.querySelector('time')).toHaveAttribute('datetime', '2026-05-02T17:30:00Z')
})

it('names a removed actor instead of leaving the line empty', () => {
  show(logs)
  expect(screen.getAllByRole('listitem')[1]).toHaveTextContent('recorded by a removed account')
})

it('renders in Thai', () => {
  show(logs, { locale: 'th' })
  expect(screen.getByRole('heading', { name: 'ขั้นตอนการดำเนินงาน' })).toBeVisible()
  const steps = screen.getAllByRole('listitem')
  expect(steps[0]).toHaveTextContent('ลงทะเบียน')
  expect(steps[0]).toHaveTextContent('รับตัวอย่างดิบแล้ว')
  expect(steps[0]).toHaveTextContent('บันทึกโดย Dr Somchai')
  expect(steps[1]).toHaveTextContent('รหัสการทดสอบ: T-0042')
  expect(steps[1]).toHaveTextContent('ผู้ดำเนินการ: Khun Nok')
  expect(steps[1]).toHaveTextContent('บัญชีที่ถูกลบแล้ว')
  expect(within(steps[1] as HTMLElement).getByText('ขั้นตอนปัจจุบัน')).toBeVisible()
})

it('says so when no step was recorded and shows an unknown state as sent', () => {
  show([])
  expect(screen.getByText('No process steps have been recorded yet.')).toBeVisible()
  expect(screen.queryByRole('list')).not.toBeInTheDocument()
})

it('keeps an unknown state readable', () => {
  show([{ ...logs[0], state: 'archived' } as ProcessLog])
  expect(screen.getByRole('listitem')).toHaveTextContent('archived')
})

it('tells readers a flagged sample keeps its status while steps advance, and only then', () => {
  const { unmount } = render(<LocaleContext value={{ locale: 'en', setLocale: () => undefined }}><ProcessTimeline logs={logs} flagged /></LocaleContext>)
  expect(screen.getByText(/keeps the Flagged status while its process steps advance/)).toBeVisible()
  unmount()
  show(logs)
  expect(screen.queryByText(/keeps the Flagged status/)).not.toBeInTheDocument()
})

it('shows an automatic note in the language of the page', () => {
  show([{ ...logs[0], notes: 'Backfilled from existing status' } as ProcessLog], { locale: 'th' })
  expect(screen.getByRole('listitem')).toHaveTextContent('หมายเหตุ: เพิ่มจากสถานะเดิมของตัวอย่าง')
})
