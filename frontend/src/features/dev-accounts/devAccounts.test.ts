import { describe, expect, it } from 'vitest'
import { DEV_PASSWORD, devAccounts } from './devAccounts'

describe('devAccounts', () => {
  it('lists three unique dev accounts on the reserved .invalid domain', () => {
    expect(devAccounts.map((account) => account.id)).toEqual(['admin', 'researcher-a', 'researcher-b'])
    expect(new Set(devAccounts.map((account) => account.email)).size).toBe(devAccounts.length)
    expect(devAccounts.every((account) => account.email.endsWith('@agriscan.invalid'))).toBe(true)
  })

  it('pins the documented dev-only password', () => {
    expect(DEV_PASSWORD).toBe('AgriScan-dev-only-2026!')
  })
})
