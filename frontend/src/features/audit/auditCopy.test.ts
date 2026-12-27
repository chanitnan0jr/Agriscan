import { expect, it } from 'vitest'
import { auditActionCopy, auditCodeCopy, auditCopy, auditFieldCopy, auditGroupCopy, translate } from './auditCopy'
import { auditGroups } from './auditCriteria'

it.each([
  ['text', auditCopy], ['groups', auditGroupCopy], ['actions', auditActionCopy], ['fields', auditFieldCopy], ['codes', auditCodeCopy],
] as const)('has the same non-empty %s keys in English and Thai', (_, copy) => {
  expect(Object.keys(copy.th)).toEqual(Object.keys(copy.en))
  for (const value of [...Object.values(copy.en), ...Object.values(copy.th)]) expect(value.trim()).not.toBe('')
})

it('names every filter group and every action the API writes', () => {
  expect(Object.keys(auditGroupCopy.en)).toEqual([...auditGroups])
  expect(Object.keys(auditActionCopy.en)).toEqual([
    'auth.sign_in', 'auth.sign_in_failed', 'auth.sign_out', 'account.google_linked', 'account.update', 'account.password_change',
    'account.password_reset_request', 'account.password_reset', 'account.temporary_password_cleared', 'user.create', 'user.update', 'user.reset_password', 'user.delete', 'sample.create', 'sample.update',
    'sample.delete', 'sample.process_step', 'sample.process_step_back', 'sample.import_create', 'sample.import_overwrite', 'sample.import_results', 'sample.export_records',
  ])
})

it('shows an unknown code as sent', () => {
  expect(translate(auditCodeCopy.en, 'cli')).toBe('Command line')
  expect(translate(auditCodeCopy.en, 'sso')).toBe('sso')
})
