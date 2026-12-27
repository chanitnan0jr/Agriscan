import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { appCopy, fillTemplate, isLocale, LocaleContext, useLocale, failureText, roleLabel } from './locale'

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

it('accepts only the supported locales', () => {
  expect(['en', 'th', 'EN', '', null, 1].map(isLocale)).toEqual([true, true, false, false, false, false])
})

it('names each role in the reader\'s language and shows an unknown one as sent', () => {
  expect(['administrator', 'researcher', 'guest', 'auditor'].map((role) => roleLabel(role, 'en'))).toEqual(['Administrator', 'Researcher', 'Guest', 'auditor'])
  expect(['administrator', 'researcher', 'guest'].map((role) => roleLabel(role, 'th'))).toEqual(['ผู้ดูแลระบบ', 'นักวิจัย', 'ผู้เยี่ยมชม'])
})

it('names a restore that could not ask the server, in both languages', () => {
  expect(appCopy.en.serverUnreachable).toBe('The server cannot be reached for the moment.')
  expect(appCopy.th.serverUnreachable).toBe('ขณะนี้ยังเชื่อมต่อเซิร์ฟเวอร์ไม่ได้')
  expect(appCopy.en.retry).toBe('Try again')
  expect(appCopy.th.retry).toBe('ลองอีกครั้ง')
})

it('has one general sentence for each kind of failed request', () => {
  const kinds = ['expired', 'denied', 'rate', 'failed', 'missing', 'invalid'] as const
  expect(kinds.map((kind) => failureText(kind, 'en'))).toEqual([
    'Your session has expired. Sign in again to continue.', 'You do not have permission to do this.',
    'Too many requests. Wait a minute and try again.', 'Something went wrong. Try again.', 'Something went wrong. Try again.', 'Something went wrong. Try again.',
  ])
  expect(failureText('rate', 'th')).toBe('ส่งคำขอมากเกินไป กรุณารอสักครู่แล้วลองใหม่')
})

it('fills known placeholders and leaves unknown ones untouched', () => {
  expect(fillTemplate('Move {id} to "{state}" {other}', { id: 'A-1', state: 'Prepared' })).toBe('Move A-1 to "Prepared" {other}')
})

it.each([
  ['head_researcher', 'Head researcher', 'หัวหน้านักวิจัย'],
  ['research_assistant', 'Research assistant', 'ผู้ช่วยวิจัย'],
  ['user', 'General user', 'ผู้ใช้ทั่วไป'],
  ['constructor', 'constructor', 'constructor'],
] as const)('labels %s in both languages and preserves unknown roles', (role, en, th) => {
  expect(roleLabel(role, 'en')).toBe(en)
  expect(roleLabel(role, 'th')).toBe(th)
})
