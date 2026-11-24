import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { appCopy, LocaleContext, useLocale } from './locale'

function Consumer() {
  const { locale } = useLocale()
  return <span>{locale}</span>
}

describe('locale module', () => {
  it('throws when useLocale is called outside LocaleProvider', () => {
    expect(() => render(<Consumer />)).toThrow('useLocale must be used within LocaleProvider')
  })

  it('returns context value when inside LocaleContext', () => {
    render(
      <LocaleContext value={{ locale: 'th', setLocale: () => undefined }}>
        <Consumer />
      </LocaleContext>,
    )
    expect(screen.getByText('th')).toBeInTheDocument()
  })

  it('defines identical non-empty keys for English and Thai copy', () => {
    const enKeys = Object.keys(appCopy.en).sort()
    const thKeys = Object.keys(appCopy.th).sort()
    expect(thKeys).toEqual(enKeys)
    for (const value of [...Object.values(appCopy.en), ...Object.values(appCopy.th)]) {
      expect(value.trim().length).toBeGreaterThan(0)
    }
  })
})
