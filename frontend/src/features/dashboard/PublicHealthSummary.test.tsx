import { render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { LocaleContext } from '../../shared/i18n/locale'
import fixture from './__fixtures__/response.json'
import { dashboardCopy } from './copy'
import PublicHealthSummary from './PublicHealthSummary'

const summary = () => within(screen.getByRole('region', { name: 'Public Health Risk Summary' }))

const enough = { ...fixture.sections, commodities: { distribution: fixture.sections.commodities.distribution.map((row) => ({ ...row, sample_count: row.sample_count + 10 })) } }

const rowOf = (commodity: string, sample_count: number, positive_count: number, positive_pct: number) => ({ commodity, sample_count, positive_count, positive_pct })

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

it('shows the note once and a hint when one region in the card is small, and none when nothing is small', () => {
  const largeCommodities = [rowOf('Rice', 10, 1, 10), rowOf('Maize', 20, 5, 25)]
  const large = { region: 'Southern', sample_count: 6, positive_count: 0, positive_pct: 0 }
  const view = render(<LocaleProvider><PublicHealthSummary sections={{
    ...fixture.sections,
    commodities: { distribution: largeCommodities },
    regional: { ...fixture.sections.regional, regions: [large, { region: 'Central', sample_count: 4, positive_count: 1, positive_pct: 25 }] },
  }} /></LocaleProvider>)
  expect(summary().getAllByText(dashboardCopy.en.smallGroupNote)).toHaveLength(1)
  expect(summary().getAllByText('n<5')).toHaveLength(1)
  expect(summary().getByText('Maize', { selector: 'span' }).parentElement?.nextElementSibling?.firstElementChild).not.toHaveAttribute('data-small')
  expect(summary().getByText('Central').parentElement).toHaveTextContent('n<5')

  view.rerender(<LocaleProvider><PublicHealthSummary sections={{
    ...fixture.sections,
    commodities: { distribution: largeCommodities },
    regional: { ...fixture.sections.regional, regions: [large] },
  }} /></LocaleProvider>)
  expect(summary().queryByText(dashboardCopy.en.smallGroupNote)).not.toBeInTheDocument()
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

it('puts commodities of 5+ samples first by rate and small ones after them faded and marked with one note when only commodities are small', () => {
  const regions = [
    { region: 'North', sample_count: 30, positive_count: 12, positive_pct: 40 },
    { region: 'South', sample_count: 20, positive_count: 5, positive_pct: 25 },
  ]
  render(<LocaleProvider><PublicHealthSummary sections={{
    ...fixture.sections,
    commodities: { distribution: [rowOf('Tiny', 1, 1, 100), rowOf('Rice', 10, 2, 20), rowOf('SmallLow', 4, 1, 25), rowOf('Maize', 20, 10, 50)] },
    regional: { ...fixture.sections.regional, regions },
  }} /></LocaleProvider>)

  const note = dashboardCopy.en.smallGroupNote
  expect(summary().getAllByText(note)).toHaveLength(1)
  const maize = summary().getByText('Maize', { selector: 'span' })
  const rice = summary().getByText('Rice', { selector: 'span' })
  const tiny = summary().getByText('Tiny', { selector: 'span' })
  const smallLow = summary().getByText('SmallLow', { selector: 'span' })
  expect(maize.compareDocumentPosition(rice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(rice.compareDocumentPosition(tiny) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(tiny.compareDocumentPosition(smallLow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

  expect(rice.parentElement?.nextElementSibling?.firstElementChild).not.toHaveAttribute('data-small')
  const tinyLabel = tiny.parentElement
  expect(tiny.parentElement?.nextElementSibling?.firstElementChild).toHaveAttribute('data-small', '')
  expect(tinyLabel).toHaveTextContent('100%')
  if (!(tinyLabel instanceof HTMLElement)) throw new Error('tiny label missing')
  expect(within(tinyLabel).getByText('n<5')).toHaveClass('dash-rank-hint')
  expect(smallLow.parentElement?.nextElementSibling?.firstElementChild).toHaveAttribute('data-small', '')

  // No small region is shown, so only commodity small-group hints are visible.
  expect(summary().getAllByText('n<5')).toHaveLength(2)
})

it('marks small regions like the ranking without changing their order and shows one note for both columns in Thai too', () => {
  render(<LocaleContext value={{ locale: 'th', setLocale: () => undefined }}><PublicHealthSummary sections={fixture.sections} /></LocaleContext>)
  const card = within(screen.getByRole('region', { name: dashboardCopy.th.healthSummary }))
  const t = dashboardCopy.th

  const central = card.getByText('Central')
  const northern = card.getByText('Northern')
  expect(central.compareDocumentPosition(northern) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

  const centralPill = card.getByText(t.level_medium)
  expect(centralPill).toHaveAttribute('data-level', 'medium')
  expect(centralPill).toHaveAttribute('data-small', '')
  expect(card.getByText(t.level_critical)).toHaveAttribute('data-small', '')
  expect(card.getAllByText(t.smallGroupHint)).toHaveLength(4) // two small commodities + two small regions
  expect(card.getAllByText(t.smallGroupNote)).toHaveLength(1)
})

it('does not show the small-group note for small groups hidden beyond the card slice limits', () => {
  const bigRegions = Array.from({ length: 5 }, (_, i) => ({ region: 'R' + (i + 1), sample_count: 20, positive_count: 2, positive_pct: 10 }))
  const bigCommodities = Array.from({ length: 4 }, (_, i) => rowOf('C' + (i + 1), 20, 2, 10 + i))
  render(<LocaleProvider><PublicHealthSummary sections={{
    ...fixture.sections,
    commodities: { distribution: [...bigCommodities, rowOf('TinyCommodity', 1, 1, 100)] },
    regional: { ...fixture.sections.regional, regions: [...bigRegions, { region: 'Tiny6', sample_count: 1, positive_count: 1, positive_pct: 100 }] },
  }} /></LocaleProvider>)

  expect(summary().queryByText('TinyCommodity')).not.toBeInTheDocument()
  expect(summary().queryByText('Tiny6')).not.toBeInTheDocument()
  expect(summary().queryByText(dashboardCopy.en.smallGroupNote)).not.toBeInTheDocument()
})
