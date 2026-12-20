import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { useLocale } from '../../shared/i18n/locale'
import { DashboardAnalytics } from './DashboardAnalytics'
import fixture from './__fixtures__/response.json'

function Th() {
  const { setLocale } = useLocale()
  return <button type="button" onClick={() => setLocale('th')}>th</button>
}

it('shows the legacy analysis card and unmounts the content while collapsed', async () => {
  render(<LocaleProvider><DashboardAnalytics sections={fixture.sections} /></LocaleProvider>)
  const user = userEvent.setup()
  const toggle = screen.getByRole('button', { name: 'Analytics & Trends' })
  expect(toggle).toHaveClass('db-icon-btn', 'dash-collapse')
  expect(toggle).toHaveAttribute('aria-controls', 'dashboard-analytics-content')
  expect(screen.getByRole('heading', { name: 'Analytics & Trends', level: 2 })).toBeVisible()
  expect(screen.getByText('Mycotoxin prevalence, commodity coverage & co-contamination patterns')).toBeVisible()
  expect(screen.getByRole('table', { name: 'Region × Commodity Detection Intensity' })).toBeVisible()
  expect(screen.getByRole('region', { name: 'Co-contamination' })).toBeVisible()
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await user.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Co-contamination' })).not.toBeInTheDocument()
  await user.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('table', { name: 'Region × Commodity Detection Intensity' })).toBeVisible()
})

it('localizes the card title, chart headings and heatmap title in Thai', async () => {
  render(<LocaleProvider><Th /><DashboardAnalytics sections={fixture.sections} /></LocaleProvider>)
  await userEvent.click(screen.getByRole('button', { name: 'th' }))
  expect(screen.getByRole('heading', { name: 'การวิเคราะห์และแนวโน้ม' })).toBeVisible()
  expect(screen.getByRole('heading', { name: 'สารพิษที่ตรวจพบบ่อยที่สุด (ตามอัตราการตรวจพบ)' })).toBeVisible()
  expect(screen.getByRole('heading', { name: 'ความเข้มการตรวจพบตามภูมิภาคและชนิดสินค้า' })).toBeVisible()
  expect(screen.getByText('กรอบสีทอง = จุดเสี่ยงสูงสุด 3 อันดับ')).toBeVisible()
  expect(screen.getByText('ระดับความเข้ม:')).toBeVisible()
})
