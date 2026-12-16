import { render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import fixture from './__fixtures__/response.json'
import PublicHealthSummary from './PublicHealthSummary'

it('retains the legacy summary columns using scoped detections, commodity rates and region totals', () => {
  render(<LocaleProvider><PublicHealthSummary sections={fixture.sections} /></LocaleProvider>)
  const summary = within(screen.getByRole('region', { name: 'Public Health Summary' }))
  expect(summary.getByText('Positive samples').nextElementSibling).toHaveTextContent('2')
  const rice = summary.getByText('Rice').parentElement
  expect(rice).toHaveTextContent('33.3%')
  expect(rice?.nextElementSibling?.firstElementChild).toHaveStyle({ width: '33.3%' })
  expect(rice?.nextElementSibling?.firstElementChild).toHaveAttribute('data-rate', '2')
  expect(summary.getByText('Central').nextElementSibling).toHaveTextContent('1 / 3')
  expect(summary.getByText('Maize').compareDocumentPosition(summary.getByText('Rice'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
})

it('orders equal detection rates by number of detections', () => {
  const sections = fixture.sections
  render(<LocaleProvider><PublicHealthSummary sections={{ ...sections, commodities: {
    distribution: [
      { commodity: 'Rice', sample_count: 2, positive_count: 1, positive_pct: 50 },
      { commodity: 'Maize', sample_count: 4, positive_count: 2, positive_pct: 50 },
    ],
  } }} /></LocaleProvider>)
  expect(screen.getByText('Maize').compareDocumentPosition(screen.getByText('Rice'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
})
