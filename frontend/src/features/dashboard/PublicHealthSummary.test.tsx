import { render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { LocaleContext } from '../../shared/i18n/locale'
import fixture from './__fixtures__/response.json'
import PublicHealthSummary from './PublicHealthSummary'

const summary = () => within(screen.getByRole('region', { name: 'Public Health Risk Summary' }))

const enough = { ...fixture.sections, commodities: { distribution: fixture.sections.commodities.distribution.map((row) => ({ ...row, sample_count: row.sample_count + 10 })) } }

it('shows driver sentences, ranked commodity bars and regional rows with level pills from scoped aggregates', () => {
  render(<LocaleProvider><PublicHealthSummary sections={enough} /></LocaleProvider>)
  expect(summary().getByRole('heading', { level: 2 })).toHaveTextContent('Public Health Risk Summary')
  expect(summary().getByText('Laboratory summary')).toHaveClass('db-badge')
  expect(summary().getAllByRole('listitem').map((item) => item.textContent).slice(0, 3)).toEqual([
    'Aflatoxin B1 is the most frequently detected toxin.',
    'Maize has the highest detection rate.',
    '2 provinces have detections; follow-up sampling is advised.',
  ])
  const maize = summary().getByText('Maize', { selector: 'span' }).parentElement
  expect(maize).toHaveTextContent('100%')
  expect(maize?.nextElementSibling?.firstElementChild).toHaveStyle({ width: '100%' })
  expect(maize?.nextElementSibling?.firstElementChild).toHaveAttribute('data-rank', '1')
  const rice = summary().getByText('Rice', { selector: 'span' }).parentElement
  expect(rice).toHaveTextContent('33.3%')
  expect(rice?.nextElementSibling?.firstElementChild).toHaveAttribute('data-rank', '2')
  const central = summary().getByText('Central').parentElement
  expect(central).toHaveTextContent('Medium Risk')
  expect(central).toHaveTextContent('1 / 3')
  expect(summary().getByText('Northern').parentElement).toHaveTextContent('Critical Risk')
  expect(summary().queryByText(/EU|threshold/i)).not.toBeInTheDocument()
})

it('leaves the highest-rate sentence out while every commodity has fewer than 5 samples', () => {
  render(<LocaleProvider><PublicHealthSummary sections={fixture.sections} /></LocaleProvider>)
  expect(summary().getAllByRole('listitem').map((item) => item.textContent).slice(0, 2)).toEqual([
    'Aflatoxin B1 is the most frequently detected toxin.',
    '2 provinces have detections; follow-up sampling is advised.',
  ])
})

it('shows the grey None pill for a region with exactly 0% detection', () => {
  render(<LocaleProvider><PublicHealthSummary sections={{ ...fixture.sections, regional: { ...fixture.sections.regional,
    regions: [{ region: 'Southern', sample_count: 6, positive_count: 0, positive_pct: 0 }] } }} /></LocaleProvider>)
  const southern = summary().getByText('Southern').parentElement
  expect(southern).toHaveTextContent('No Detection')
  expect(within(southern as HTMLElement).getByText('No Detection')).toHaveAttribute('data-level', 'none')
})

it('orders equal detection rates by number of detections and keeps at most four commodities', () => {
  const row = (commodity: string, positive_count: number, positive_pct: number) => ({ commodity, sample_count: 10, positive_count, positive_pct })
  render(<LocaleProvider><PublicHealthSummary sections={{ ...fixture.sections, commodities: {
    distribution: [row('Rice', 1, 50), row('Maize', 2, 50), row('Oat', 1, 10), row('Soy', 1, 20), row('Teff', 1, 5)],
  } }} /></LocaleProvider>)
  const bars = [...document.querySelectorAll('.db-bar-label span')].map((item) => item.textContent)
  expect(bars).toEqual(['Maize', 'Rice', 'Soy', 'Oat'])
  expect([...document.querySelectorAll('.db-bar > i')].map((item) => item.getAttribute('data-rank'))).toEqual(['1', '2', '3', '4'])
})

it('handles an empty aggregate and renders Thai copy', () => {
  const sections = {
    ...fixture.sections, commodities: { distribution: [] },
    toxins: { distribution: [] }, regional: { provinces: [], regions: [] },
  }
  render(<LocaleContext value={{ locale: 'th', setLocale: () => undefined }}><PublicHealthSummary sections={sections} /></LocaleContext>)
  const card = within(screen.getByRole('region', { name: 'สรุปความเสี่ยงด้านสาธารณสุข' }))
  expect(card.getByText('ไม่พบการตรวจพบในข้อมูลที่เลือก')).toBeVisible()
  expect(card.getByText('ปัจจัยเสี่ยงหลัก')).toBeVisible()
  expect(card.queryAllByRole('listitem')).toHaveLength(1)
})
