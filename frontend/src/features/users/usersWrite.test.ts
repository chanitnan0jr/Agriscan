import { expect, it } from 'vitest'
import { ApiError } from '../../shared/api/client'
import type { ManagedUser } from './usersApi'
import { classifyUserError, createUserBody, emptyUserValues, patchUserBody, validateUserValues, valuesFromUser } from './usersWrite'

const user: ManagedUser = {
  id: 2, email: 'b@lab.example', name: 'Bee', role: 'researcher', is_active: true, must_change_password: false,
  google_linked: false, has_password: true, sample_count: 0, deletable: true, created_at: 'then', updated_at: 'stamp',
}

it('starts a new user as a researcher and an edit from the stored values', () => {
  expect(emptyUserValues).toEqual({ name: '', email: '', role: 'researcher' })
  expect(valuesFromUser(user)).toEqual({ name: 'Bee', email: 'b@lab.example', role: 'researcher' })
})

it('requires a name and an email', () => {
  expect(validateUserValues({ name: ' ', email: '', role: 'researcher' }).map(({ field, code }) => [field, code]))
    .toEqual([['name', 'MISSING_REQUIRED_FIELD'], ['email', 'MISSING_REQUIRED_FIELD']])
  expect(validateUserValues(valuesFromUser(user))).toEqual([])
})

it('trims the create body', () => {
  expect(createUserBody({ name: ' Bee ', email: ' b@lab.example ', role: 'administrator' })).toEqual({ name: 'Bee', email: 'b@lab.example', role: 'administrator' })
})

it('patches only what changed, with updated_at', () => {
  expect(patchUserBody(user, { ...valuesFromUser(user), name: ' Bee ' }, false)).toBeNull()
  expect(patchUserBody(user, { ...valuesFromUser(user), name: 'B' }, false)).toEqual({ updated_at: 'stamp', name: 'B' })
  expect(patchUserBody(user, { ...valuesFromUser(user), email: 'c@lab.example' }, false)).toEqual({ updated_at: 'stamp', email: 'c@lab.example' })
  expect(patchUserBody(user, { ...valuesFromUser(user), role: 'administrator' }, false)).toEqual({ updated_at: 'stamp', role: 'administrator' })
})

it('limits a change of your own account to the name', () => {
  expect(patchUserBody(user, { name: 'B', email: 'c@lab.example', role: 'administrator' }, true)).toEqual({ updated_at: 'stamp', name: 'B' })
  expect(patchUserBody(user, { name: 'Bee', email: 'c@lab.example', role: 'administrator' }, true)).toBeNull()
})

it('tells conflicts and refused actions apart from other failures', () => {
  expect(classifyUserError(new ApiError(409, 'VERSION_CONFLICT', ''))).toEqual({ kind: 'conflict' })
  for (const code of ['USER_HAS_ACTIVITY', 'SELF_CHANGE_FORBIDDEN']) {
    expect(classifyUserError(new ApiError(409, code, ''))).toEqual({ kind: 'rule', code })
  }
  expect(classifyUserError(new ApiError(409, 'OTHER', ''))).toEqual({ kind: 'failed' })
  expect(classifyUserError(new ApiError(500, 'SELF_CHANGE_FORBIDDEN', ''))).toEqual({ kind: 'failed' })
  expect(classifyUserError(new ApiError(404, 'USER_NOT_FOUND', ''))).toEqual({ kind: 'missing' })
  expect(classifyUserError(new Error('offline'))).toEqual({ kind: 'failed' })
})
