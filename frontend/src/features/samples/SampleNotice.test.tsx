import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { expect, it } from 'vitest'
import { LocaleContext, type Locale } from '../../shared/i18n/locale'
import { SampleNotice } from './SampleNotice'
import { noticeState } from './sampleWrite'

function renderNotice(state: unknown, locale: Locale = 'en') {
  render(
    <MemoryRouter initialEntries={[{ pathname: '/samples', state }]}>
      <LocaleContext value={{ locale, setLocale: () => undefined }}><SampleNotice /></LocaleContext>
    </MemoryRouter>,
  )
}

it.each([
  ['created', 'en', 'Sample A+B was created.'], ['saved', 'en', 'Sample A+B was saved.'],
  ['deleted', 'th', 'ลบตัวอย่าง A+B แล้ว'],
] as const)('announces a %s sample in %s', (kind, locale, text) => {
  renderNotice(noticeState(kind, 'A+B'), locale)
  expect(screen.getByRole('status')).toHaveTextContent(text)
})

it('renders nothing without a valid notice', () => {
  renderNotice({ notice: { kind: 'bogus', id: 'A' } })
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})
