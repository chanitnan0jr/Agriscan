import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { LocaleContext, type Locale } from '../shared/i18n/locale'
import { AppFooter } from './AppFooter'

function renderFooter(locale: Locale) {
  return render(
    <LocaleContext value={{ locale, setLocale: () => undefined }}>
      <AppFooter />
    </LocaleContext>,
  )
}

describe('AppFooter', () => {
  it('renders English footer brand, columns, links, and copyright', () => {
    renderFooter('en')
    expect(screen.getByRole('heading', { name: 'Platform' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Research' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Overview' })).toHaveAttribute('href', '#highlights')
    expect(screen.getByRole('link', { name: 'Partners & networks' })).toHaveAttribute('href', '#partners')
    expect(screen.getByText('© 2026 CoE-GFS · Thammasat University')).toBeInTheDocument()
  })

  it('renders Thai footer labels when locale is th', () => {
    renderFooter('th')
    expect(screen.getByRole('heading', { name: 'แพลตฟอร์ม' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'งานวิจัย' })).toBeInTheDocument()
    expect(screen.getByText('© 2026 CoE-GFS · มหาวิทยาลัยธรรมศาสตร์')).toBeInTheDocument()
  })
})

