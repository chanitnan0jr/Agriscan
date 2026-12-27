import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AuthContext, parseAuthSession, useAuth } from './auth'

function AuthConsumer() {
  const { initializing } = useAuth()
  return <span>{String(initializing)}</span>
}

const validPayload = {
  access_token: 'tok-abc',
  expires_in: 900,
  user: { id: 7, email: 'lab@tu.ac.th', name: '  Dr. Somchai  ', role: 'researcher', must_change_password: false },
  permissions: [{ action: 'dashboard:view_internal', data_scope: 'own_samples' }],
}

describe('auth module', () => {
  it('throws when useAuth is used outside AuthProvider', () => {
    expect(() => render(<AuthConsumer />)).toThrow('useAuth must be used within AuthProvider')
  })

  it('returns AuthContext value when provided', () => {
    render(
      <AuthContext
        value={{
          session: null,
          initializing: false,
          restoreFailed: false,
          restoreSession: () => undefined,
          login: async () => undefined,
          forgetSession: () => undefined,
          replaceSession: () => undefined, renameUser: () => undefined,
          logout: async () => undefined,
          can: () => false,
        }}
      >
        <AuthConsumer />
      </AuthContext>,
    )
    expect(screen.getByText('false')).toBeInTheDocument()
  })

  it('parses a valid session payload and trims user name', () => {
    expect(parseAuthSession(validPayload)).toEqual({
      accessToken: 'tok-abc',
      expiresIn: 900,
      user: { id: 7, email: 'lab@tu.ac.th', name: 'Dr. Somchai', role: 'researcher', must_change_password: false },
      permissions: [{ action: 'dashboard:view_internal', data_scope: 'own_samples' }],
    })
  })

  it('accepts empty permissions array for guest-like authenticated users', () => {
    const parsed = parseAuthSession({ ...validPayload, permissions: [] })
    expect(parsed?.permissions).toEqual([])
  })

  it.each<[string, unknown]>([
    ['null root', null],
    ['primitive root', 'bad'],
    ['missing access_token', { ...validPayload, access_token: '' }],
    ['whitespace access_token', { ...validPayload, access_token: '   ' }],
    ['non-string access_token', { ...validPayload, access_token: 123 }],
    ['zero expires_in', { ...validPayload, expires_in: 0 }],
    ['negative expires_in', { ...validPayload, expires_in: -1 }],
    ['NaN expires_in', { ...validPayload, expires_in: Number.NaN }],
    ['Infinity expires_in', { ...validPayload, expires_in: Number.POSITIVE_INFINITY }],
    ['non-number expires_in', { ...validPayload, expires_in: '900' }],
    ['null user', { ...validPayload, user: null }],
    ['non-array permissions', { ...validPayload, permissions: {} }],
    ['zero user id', { ...validPayload, user: { ...validPayload.user, id: 0 } }],
    ['float user id', { ...validPayload, user: { ...validPayload.user, id: 1.5 } }],
    ['string user id', { ...validPayload, user: { ...validPayload.user, id: '1' } }],
    ['blank user email', { ...validPayload, user: { ...validPayload.user, email: ' ' } }],
    ['non-string user email', { ...validPayload, user: { ...validPayload.user, email: 1 } }],
    ['blank user name', { ...validPayload, user: { ...validPayload.user, name: '   ' } }],
    ['non-string user name', { ...validPayload, user: { ...validPayload.user, name: null } }],
    ['blank user role', { ...validPayload, user: { ...validPayload.user, role: '' } }],
    ['whitespace user role', { ...validPayload, user: { ...validPayload.user, role: '   ' } }],
    ['non-string user role', { ...validPayload, user: { ...validPayload.user, role: 42 } }],
    ['missing must_change_password', { ...validPayload, user: { id: 7, email: 'lab@tu.ac.th', name: 'A', role: 'researcher' } }],
    ['non-boolean must_change_password', { ...validPayload, user: { ...validPayload.user, must_change_password: 'yes' } }],
    ['non-object permission entry', { ...validPayload, permissions: ['bad'] }],
    ['blank permission action', { ...validPayload, permissions: [{ action: ' ', data_scope: 'own_samples' }] }],
    ['non-string permission action', { ...validPayload, permissions: [{ action: 1, data_scope: 'own_samples' }] }],
    ['blank permission data_scope', { ...validPayload, permissions: [{ action: 'a', data_scope: '' }] }],
    ['whitespace permission data_scope', { ...validPayload, permissions: [{ action: 'a', data_scope: '   ' }] }],
    ['non-string permission data_scope', { ...validPayload, permissions: [{ action: 'a', data_scope: null }] }],
  ])('rejects invalid payload: %s', (_label, payload) => {
    expect(parseAuthSession(payload)).toBeNull()
  })
})
