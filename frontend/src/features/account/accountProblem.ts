import type { RequestFailure } from '../../shared/api/client'
import type { Locale } from '../../shared/i18n/locale'
import { accountCopy, accountErrorKeys } from './accountCopy'

/** The password length the server accepts (backend auth/policy.go). */
export const passwordMinLength = 12
export const passwordMaxLength = 128

type Copy = (typeof accountCopy)[Locale]
const errorKeys: Readonly<Record<string, (typeof accountErrorKeys)[keyof typeof accountErrorKeys]>> = accountErrorKeys

/**
 * Field errors → one localized message per field (the first error of a field wins); unknown codes keep the server's message.
 * Called while rendering, so switching language also retranslates errors already on screen.
 */
export function fieldMessages(failure: RequestFailure | null, t: Copy): Readonly<Record<string, string>> {
  const byField: Record<string, string> = {}
  if (failure?.kind !== 'invalid') return byField
  for (const error of failure.errors) {
    const key = errorKeys[error.code]
    byField[error.field] ??= key ? t[key] : error.message
  }
  return byField
}
