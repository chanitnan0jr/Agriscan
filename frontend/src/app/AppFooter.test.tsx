import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { LocaleContext, type Locale } from '../shared/i18n/locale'
import { AppFooter } from './AppFooter'

function renderFooter(locale: Locale, homeSectionPrefix?: string, compact?: boolean) {
  const footer = (
    <LocaleContext value={{ locale, setLocale: () => undefined }}>
      <AppFooter
        {...(homeSectionPrefix === undefined ? {} : { homeSectionPrefix })}
        {...(compact === undefined ? {} : { compact })}
      />
    </LocaleContext>
  )
  return render(homeSectionPrefix ? <MemoryRouter>{footer}</MemoryRouter> : footer)
}

describe('AppFooter', () => {
  it('renders English footer brand, columns, links, and copyright', () => {
    renderFooter('en')
    expect(screen.getByRole('heading', { name: 'Platform' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'CoE-GFS' })).toHaveAttribute('href', '#main-content')
    expect(screen.getByRole('heading', { name: 'Research' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Overview' })).toHaveAttribute('href', '#highlights')
    expect(screen.getByRole('link', { name: 'Partners & networks' })).toHaveAttribute('href', '#partners')
    expect(screen.getByText('© 2026 CoE-GFS · Thammasat University')).toBeInTheDocument()
  })

  it('links to home sections from another page', () => {
    renderFooter('en', '/')
    expect(screen.getByRole('link', { name: 'CoE-GFS' })).toHaveAttribute('href', '/#main-content')
    expect(screen.getByRole('link', { name: 'Overview' })).toHaveAttribute('href', '/#highlights')
  })

  it('renders Thai footer labels when locale is th', () => {
    renderFooter('th')
    expect(screen.getByRole('heading', { name: 'แพลตฟอร์ม' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'งานวิจัย' })).toBeInTheDocument()
    expect(screen.getByText('© 2026 CoE-GFS · มหาวิทยาลัยธรรมศาสตร์')).toBeInTheDocument()
  })

  it('renders a compact workspace footer when compact is true', () => {
    renderFooter('en', '/', true)
    expect(screen.queryByRole('heading', { name: 'Platform' })).not.toBeInTheDocument()
    expect(screen.getByText('© 2026 CoE-GFS · Thammasat University')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/#main-content')
    expect(screen.getByRole('link', { name: 'Overview' })).toHaveAttribute('href', '/#highlights')
  })

  it('renders the compact workspace footer in Thai', () => {
    renderFooter('th', '/', true)
    expect(screen.getByText('© 2026 CoE-GFS · มหาวิทยาลัยธรรมศาสตร์')).toBeVisible()
    expect(screen.getByRole('link', { name: 'หน้าแรก' })).toHaveAttribute('href', '/#main-content')
    expect(screen.getByRole('link', { name: 'ภาพรวม' })).toHaveAttribute('href', '/#highlights')
  })
})
