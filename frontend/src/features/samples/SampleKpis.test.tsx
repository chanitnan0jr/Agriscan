import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { expect, it } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import { SampleKpis, type SampleKpiStats } from './SampleKpis'

const stats: SampleKpiStats = { total: 40, counts: { pending: 4, in_progress: 6, completed: 22, flagged: 8 } }

function show(value: SampleKpiStats | null, locale: Locale = 'en', query = '') {
  render(
    <MemoryRouter>
      <LocaleContext value={{ locale, setLocale: () => undefined }}>
        <SampleKpis stats={value} criteria={new URLSearchParams(query)} />
      </LocaleContext>
    </MemoryRouter>,
  )
}

it('shows four clickable status KPI links preserving filters and dropping page', () => {
  show(stats, 'en', 'province=Bangkok&status=completed&page=3')
  const nav = screen.getByRole('navigation', { name: 'Sample status summary' })
  expect(nav).toHaveAttribute('aria-busy', 'false')

  const total = within(nav).getByRole('link', { name: /Total samples/ })
  expect(total).toHaveTextContent('Total samples40100%')
  expect(total).toHaveAttribute('href', '/samples?province=Bangkok')
  expect(total).not.toHaveAttribute('aria-current')

  const completed = within(nav).getByRole('link', { name: /Completed/ })
  expect(completed).toHaveTextContent('Completed2255%')
  expect(completed).toHaveAttribute('href', '/samples?province=Bangkok&status=completed')
  expect(completed).toHaveAttribute('aria-current', 'page')
  expect(completed).toHaveAttribute('data-tone', 'completed')

  const queue = within(nav).getByRole('link', { name: /In analysis/ })
  expect(queue).toHaveTextContent('In analysis1025%')
  expect(queue).toHaveAttribute('href', '/samples?province=Bangkok&status=in_analysis')
  expect(queue).toHaveAttribute('data-tone', 'in_progress')

  const flagged = within(nav).getByRole('link', { name: /Flagged/ })
  expect(flagged).toHaveTextContent('Flagged820%')
  expect(flagged).toHaveAttribute('href', '/samples?province=Bangkok&status=flagged')
  expect(flagged).toHaveAttribute('data-tone', 'flagged')
})

it('marks Total samples active when no status filter is selected and localizes in Thai', () => {
  show(stats, 'th')
  const nav = screen.getByRole('navigation', { name: 'สรุปสถานะตัวอย่าง' })
  expect(within(nav).getByRole('link', { name: /ตัวอย่างทั้งหมด/ })).toHaveAttribute('aria-current', 'page')
  expect(within(nav).getByRole('link', { name: /เสร็จแล้ว/ })).toHaveTextContent('2255%')
  expect(within(nav).getByRole('link', { name: /กำลังดำเนินการ/ })).toHaveTextContent('1025%')
  expect(within(nav).getByRole('link', { name: /ต้องตรวจสอบ/ })).toHaveTextContent('820%')
})

it('rounds shares and reports 0% when total is 0 without dividing by zero', () => {
  show({ total: 0, counts: { pending: 0, in_progress: 0, completed: 0, flagged: 0 } })
  const nav = screen.getByRole('navigation', { name: 'Sample status summary' })
  expect(within(nav).getByRole('link', { name: /Total samples/ })).toHaveTextContent('00%')
  expect(within(nav).getByRole('link', { name: /Completed/ })).toHaveTextContent('00%')
  expect(within(nav).getByRole('link', { name: /In analysis/ })).toHaveTextContent('00%')
})

it('shows dashes without percentages while loading', () => {
  show(null)
  const nav = screen.getByRole('navigation', { name: 'Sample status summary' })
  expect(nav).toHaveAttribute('aria-busy', 'true')
  expect(screen.getAllByText('—')).toHaveLength(4)
  expect(screen.queryByText(/%/)).not.toBeInTheDocument()
})
