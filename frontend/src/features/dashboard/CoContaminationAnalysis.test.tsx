import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { useLocale } from '../../shared/i18n/locale'
import fixture from './__fixtures__/response.json'
import CoContaminationAnalysis from './CoContaminationAnalysis'

function LocaleSwitcher() {
  const { locale, setLocale } = useLocale()
  return <button type="button" onClick={() => setLocale(locale === 'en' ? 'th' : 'en')}>switch</button>
}

const data = fixture.sections.co_contamination
it('shows the three headline stats with the average to one decimal', () => {
  render(<LocaleProvider><CoContaminationAnalysis data={{ ...data, summary: { ...data.summary, avg_toxins_per_sample: 2, pct_two_plus: 77.4, pct_three_plus: 59.7 } }} /></LocaleProvider>)
  expect(screen.getByText('Avg toxins per positive sample').nextElementSibling).toHaveTextContent('2.0')
  expect(screen.getByText('Samples with 2+ toxins').nextElementSibling).toHaveTextContent('77.4%')
  expect(screen.getByText('Samples with 3+ toxins').nextElementSibling).toHaveTextContent('59.7%')
  expect(screen.getAllByRole('term').map((term) => term.parentElement?.lastElementChild?.tagName)).toEqual(['DD', 'DD', 'DD'])
})

it('plots the combinations of the section', () => {
  render(<LocaleProvider><CoContaminationAnalysis data={data} /></LocaleProvider>)
  expect(within(screen.getByRole('group', { name: 'Toxin combinations' })).getAllByRole('radio')).toHaveLength(Math.min(data.intersections.length, 12))
})

it('places the network and burden panels side by side with info hints and no legacy threshold wording', () => {
  const { container } = render(<LocaleProvider><CoContaminationAnalysis data={data} /></LocaleProvider>)
  const panels = container.querySelector('.db-panels')
  expect(panels?.children).toHaveLength(2)
  expect(screen.getByRole('heading', { name: 'Network Strength Analysis' })).toBeVisible()
  expect(screen.getByRole('heading', { name: 'Burden Distribution (Toxins per Sample)' })).toBeVisible()
  expect(screen.getByRole('img', { name: 'Co-occurrence network' }).closest('.db-panel')).toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'Toxins per positive sample' }).closest('.db-panel')).toHaveClass('db-panel-pad')
  expect(screen.getByRole('button', { name: /^Chart description: Shows which toxins/ })).toBeVisible()
  expect(screen.getByRole('button', { name: /^Chart description: How many different toxins/ })).toBeVisible()
  expect(screen.queryByText(/threshold/i)).not.toBeInTheDocument()
  // Legacy had no sub-toggle: the section is a plain region.
  expect(screen.queryByRole('button', { name: 'Co-contamination' })).not.toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'Co-contamination' })).toBeVisible()
})

it('keeps the network panel at full height with a muted empty message and localizes it', async () => {
  const { container } = render(<LocaleProvider>
    <LocaleSwitcher />
    <CoContaminationAnalysis data={{ ...data, network: { nodes: [], links: [] } }} />
  </LocaleProvider>)
  const panel = container.querySelector('.db-panel')
  expect(panel).toContainElement(screen.getByText('No co-occurrence detected'))
  expect(container.querySelectorAll('.db-panels > div')).toHaveLength(2)
  expect(screen.getByRole('region', { name: 'Toxins per positive sample' })).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'switch' }))
  expect(screen.getByText('ไม่พบสารที่ตรวจพบร่วมกัน')).toBeVisible()
  expect(screen.getByText('ชุดสารที่พบร่วมกันบ่อย')).toBeVisible()
  expect(screen.getByRole('group', { name: 'ชุดสารพิษที่พบร่วมกัน' })).toBeInTheDocument()
  expect(screen.getByText('ตัวอย่างที่พบสาร 2 ชนิดขึ้นไป')).toBeVisible()
})
