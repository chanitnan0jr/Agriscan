import { ApiError, classifyFailure, type FieldError, type RequestFailure } from '../../shared/api/client'
import { userRuleKeys } from './usersCopy'
import type { ManagedUser, UserCreateBody, UserPatchBody } from './usersApi'

export type UserFormValues = { readonly name: string; readonly email: string; readonly role: string }

export const emptyUserValues: UserFormValues = { name: '', email: '', role: 'researcher' }

export function valuesFromUser(user: ManagedUser): UserFormValues {
  return { name: user.name, email: user.email, role: user.role }
}

/** Required-field checks only: the address format and duplicates are the server's call (422 USER_INVALID). */
export function validateUserValues(values: UserFormValues): FieldError[] {
  const errors: FieldError[] = []
  for (const field of ['name', 'email'] as const) {
    if (values[field].trim() === '') errors.push({ field, code: 'MISSING_REQUIRED_FIELD', message: 'required' })
  }
  return errors
}

export function createUserBody(values: UserFormValues): UserCreateBody {
  return { email: values.email.trim(), name: values.name.trim(), role: values.role }
}

/** PATCH body with only the changed fields plus updated_at, or null when nothing changed. `self` limits it to the name. */
export function patchUserBody(user: ManagedUser, values: UserFormValues, self: boolean): UserPatchBody | null {
  const name = values.name.trim()
  const email = values.email.trim()
  const changes = {
    ...(name !== user.name ? { name } : {}),
    ...(!self && email !== user.email ? { email } : {}),
    ...(!self && values.role !== user.role ? { role: values.role } : {}),
  }
  return Object.keys(changes).length === 0 ? null : { updated_at: user.updated_at, ...changes }
}

export type RuleCode = keyof typeof userRuleKeys
export type UserFailure =
  | RequestFailure
  | { readonly kind: 'conflict' }
  | { readonly kind: 'rule'; readonly code: RuleCode }

function isRuleCode(code: string): code is RuleCode {
  return Object.hasOwn(userRuleKeys, code)
}

/** Maps an API problem onto what the page should say. */
export function classifyUserError(error: unknown): UserFailure {
  if (error instanceof ApiError) {
    if (error.code === 'VERSION_CONFLICT') return { kind: 'conflict' }
    if (error.status === 409 && isRuleCode(error.code)) return { kind: 'rule', code: error.code }
  }
  return classifyFailure(error)
}
