import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { useLocale } from '../../shared/i18n/locale'
import { ChartInfo } from './ChartInfo'

function Th() {
  const { setLocale } = useLocale()
  return <button type="button" onClick={() => setLocale('th')}>th</button>
}

it('names the icon button with the chart description and shows it as a tooltip, in both languages', async () => {
  render(<LocaleProvider><Th /><ChartInfo text="Explains the chart" /></LocaleProvider>)
  const info = screen.getByRole('button', { name: 'Chart description: Explains the chart' })
  expect(info).toHaveAttribute('title', 'Explains the chart')
  expect(info).toHaveAttribute('type', 'button')
  await userEvent.click(screen.getByRole('button', { name: 'th' }))
  expect(screen.getByRole('button', { name: 'คำอธิบายแผนภูมิ: Explains the chart' })).toBeVisible()
})
