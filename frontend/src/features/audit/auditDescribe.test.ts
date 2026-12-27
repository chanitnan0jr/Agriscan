import { expect, it } from 'vitest'
import type { AuditEntry } from './auditApi'
import { auditFieldCopy } from './auditCopy'
import { describeMetadata, hasDetails, isFailedSignIn, personName, singleSide, summary } from './auditDescribe'

const entry = (action: string, metadata: Record<string, unknown> = {}, extra: Partial<AuditEntry> = {}): AuditEntry => ({
  id: 1, created_at: '2026-01-02T03:04:05Z', action, group: 'sample', resource_type: 'sample', resource_id: 'A-1', resource_exists: true, actor: null, target: null,
  metadata, ...extra,
})

const rows = (metadata: Record<string, unknown>, locale: 'en' | 'th' = 'en') =>
  describeMetadata(entry('x', metadata), locale).changes.map((row) => `${row.label}: ${row.from} > ${row.to}`)
const facts = (metadata: Record<string, unknown>, locale: 'en' | 'th' = 'en') =>
  describeMetadata(entry('x', metadata), locale).facts.map((fact) => `${fact.label}: ${fact.value}`)

it('names the person, and says why there is none', () => {
  expect(personName(entry('auth.sign_in', {}, { actor: { id: 1, name: 'Nida', email: 'n@lab.example' } }), 'en')).toBe('Nida')
  expect(personName(entry('auth.sign_in_failed'), 'en')).toBe('Not signed in')
  expect(personName(entry('user.create', { source: 'cli' }), 'en')).toBe('Command line')
  expect(personName(entry('account.update'), 'th')).toBe('ระบบ')
  expect(isFailedSignIn(entry('auth.sign_in_failed'))).toBe(true)
  expect(isFailedSignIn(entry('auth.sign_in'))).toBe(false)
})

it.each([
  ['auth.sign_in', { method: 'password' }, 'Signed in with password', 'เข้าสู่ระบบด้วยรหัสผ่าน'],
  ['auth.sign_in', { method: 'google' }, 'Signed in with Google', 'เข้าสู่ระบบด้วย Google'],
  ['auth.sign_in_failed', { method: 'password', reason: 'wrong_password' }, 'Sign-in with password: wrong password', 'เข้าสู่ระบบด้วยรหัสผ่าน: รหัสผ่านไม่ถูกต้อง'],
  ['sample.process_step', { process: { from: null, to: 'analyzing' } }, 'Moved a sample to "Analyzing"', 'เลื่อนตัวอย่างไปขั้น "กำลังวิเคราะห์"'],
  ['sample.process_step', {}, 'Moved a sample to "—"', 'เลื่อนตัวอย่างไปขั้น "—"'],
  ['sample.process_step_back', { process: { from: 'preparing', to: 'registered' } }, 'Took a sample back from "Preparing"', 'ถอยตัวอย่างจากขั้น "กำลังเตรียม"'],
  ['sample.process_step_back', {}, 'Took a sample back from "—"', 'ถอยตัวอย่างจากขั้น "—"'],
  ['sample.export_records', { format: 'csv', row_count: 12 }, 'Exported records as CSV (12 rows)', 'ส่งออกข้อมูลเป็น CSV (12 แถว)'],
  ['sample.export_records', { format: 'xlsx', row_count: 0, aborted: true }, 'Exported records as XLSX (0 rows) · Stopped early', 'ส่งออกข้อมูลเป็น XLSX (0 แถว) · หยุดก่อนเสร็จ'],
  ['auth.sign_out', {}, 'Signed out', 'ออกจากระบบ'],
  ['auth.sign_out', { everywhere: true }, 'Signed out · All devices', 'ออกจากระบบ · ทุกอุปกรณ์'],
  ['sample.merge', {}, 'sample.merge', 'sample.merge'],
])('says what happened for %s', (action, metadata, en, th) => {
  expect(summary(entry(action, metadata), 'en')).toBe(en)
  expect(summary(entry(action, metadata), 'th')).toBe(th)
})

it('shows field and toxin changes as old and new values with readable names', () => {
  expect(rows({
    fields: {
      status: { from: 'pending', to: 'completed' }, sample_type: { from: null, to: 'market' }, purpose: { from: 'research', to: 'customer' },
      processing_type: { from: 'raw', to: 'dried' }, screening_result: { from: '', to: 'positive' }, collection_date: { from: null, to: '2026-03-04' },
      moisture: { from: 1, to: 2 },
    },
    results: { AFB1: { from: null, to: '<LOD' } },
  })).toEqual([
    'Status: Pending > Completed', 'Sample type: — > Market', 'Purpose: Research > Customer', 'Processing type: Raw > Dried',
    'Screening result: — > Positive', 'Collection date: — > 04/03/2026', 'moisture: 1 > 2', 'AFB1: — > <LOD',
  ])
  expect(rows({ results_deleted: { OTA: '0.5' } })).toEqual(['OTA: 0.5 > Deleted'])
  expect(rows({ results: { OTA: { from: '0.5', to: null } }, fields: { purpose: { from: 'research', to: null } } })).toEqual(['OTA: 0.5 > Deleted', 'Purpose: Research > —'])
})

it('shows what an import replaced, and how many results the row had', () => {
  const metadata = {
    row_number: 9, toxins_count: 2, fields: { sub_type: { from: 'Rice', to: 'Maize' } }, results: { AFB1: { from: '0.00001', to: '<LOD' }, FB1: { from: null, to: '3' } },
  }
  expect(rows(metadata)).toEqual(['Commodity / sub-type: Rice > Maize', 'AFB1: 0.00001 > <LOD', 'FB1: — > 3'])
  expect(facts(metadata)).toEqual(['Row in the file: 9', 'Toxin results: 2'])
})

it('reads the full copy of a deleted sample, one line per process step', () => {
  const metadata = {
    fields: {
      recorded_by_id: { from: 7, to: null }, received_at: { from: '2026-01-05T03:04:00Z', to: null }, created_at: { from: '2026-01-05T03:05:00Z', to: null },
    },
    results_deleted: { AFB1: '0.00001' }, result_units: { AFB1: 'ng_g' }, result_notes: { AFB1: 'second run' },
    process_logs: [
      { state: 'registered', test_id: '', notes: '', conducted_by_id: 7, created_at: '2026-01-05T03:05:00Z' },
      { state: 'completed', test_id: 'T-9', performed_by: 'Nok', notes: 'Completed automatically: test results were recorded', created_at: '2026-01-06T03:05:00+00:00' },
    ],
  }
  const deleted = describeMetadata(entry('sample.delete', metadata), 'en')
  expect(deleted.changes.map((row) => `${row.label}: ${row.from}`)).toEqual([
    'Registered by: Account #7', 'Received: 05/01/2026 10:04', 'Created: 05/01/2026 10:05', 'AFB1: 0.00001',
    'Process step · Registered: 05/01/2026 10:05 · Account #7',
    'Process step · Completed: 06/01/2026 10:05 · Performed by: Nok · Test ID: T-9 · Completed automatically: test results were recorded',
  ])
  expect(deleted.facts.map((fact) => `${fact.label}: ${fact.value}`)).toEqual(['Result units: AFB1: ng_g', 'Result notes: AFB1: second run'])
  expect(describeMetadata(entry('sample.delete', metadata), 'th').changes.at(-1)).toMatchObject({
    label: 'ขั้นตอน · เสร็จสิ้น', from: '06/01/2026 10:05 · ผู้ดำเนินการ: Nok · รหัสการทดสอบ: T-9 · เสร็จสิ้นอัตโนมัติ: บันทึกผลการทดสอบแล้ว',
  })
})

it('keeps a row per step even when a state repeats, and skips what is not a step', () => {
  const step = { state: 'completed', created_at: '2026-01-05T03:05:00Z' }
  const { changes } = describeMetadata(entry('sample.delete', { process_logs: [step, step, 'odd'] }), 'en')
  expect(changes.map((row) => row.from)).toEqual(['05/01/2026 10:05', '05/01/2026 10:05'])
  expect(new Set(changes.map((row) => row.key)).size).toBe(2)
})

it('reads the removed process step of a take-back, with its reason', () => {
  expect(rows({
    process: { from: 'prepared', to: 'preparing' },
    removed: { state: 'prepared', test_id: 'T-9', notes: 'ran twice', performed_by: 'Nok', conducted_by_id: 7, created_at: '2026-01-05T03:05:00Z' },
    reason: 'approved by mistake',
  })).toEqual(['Process step: Prepared > Preparing', 'Process step · Prepared: 05/01/2026 10:05 · Account #7 · Performed by: Nok · Test ID: T-9 · ran twice > —'])
  expect(facts({ reason: 'approved by mistake' })).toEqual(['Reason: approved by mistake'])
  expect(facts({ removed: 'odd' })).toEqual(['removed: odd'])
})

it('shows account changes and the process step', () => {
  expect(rows({
    name: { from: 'A', to: 'B' }, role: { from: 'researcher', to: 'administrator' }, is_active: { from: true, to: false },
    process: { from: 'registered', to: 'preparing' },
  })).toEqual(['Name: A > B', 'Role: Researcher > Administrator', 'Account status: Active > Inactive', 'Process step: Registered > Preparing'])
  expect(rows({ is_active: { from: false, to: true } }, 'th')).toEqual(['สถานะบัญชี: ปิดการใช้งาน > ใช้งานอยู่'])
})

it('lists everything else as short facts, skipping empty ones', () => {
  expect(facts({
    test_id: '', notes: null, was_temporary: true, google_unlinked: false, expires_at: '2026-01-05T03:04:00Z', source: 'api', by: 'google_sign_in',
    row_count: 3, data_scope: 'own_samples', format: 'csv',
    filters: { province: ['Bangkok', 'Nan'], from: '2026-01-01', to: '2026-01-31', search: 'rice', status: 'flagged', recorded_by: 'me' },
  })).toEqual([
    'Replaced a temporary password: Yes', 'Google link removed: No', 'Temporary password expires: 05/01/2026 10:04', 'Made from: Users page',
    'Through: Google sign-in', 'Rows: 3', 'Data scope: Own samples', 'File format: CSV', 'Province: Bangkok, Nan', 'Start date: 01/01/2026',
    'End date: 31/01/2026', 'Search text: rice', 'Status: Flagged', 'Recorded by: The account that exported',
  ])
})

it('falls back to key and value for what it does not know, never to raw JSON', () => {
  expect(facts({ shape: { size: 2, colour: { main: 'red' } }, tags: ['a', 'b'], fields: 'odd' })).toEqual([
    'shape: size: 2, colour: main: red', 'tags: a, b', 'fields: odd',
  ])
  expect(rows({ fields: { status: 'flagged' }, weight: { from: 1, to: undefined } })).toEqual(['Status: — > Flagged', 'weight: 1 > —'])
  expect(describeMetadata(entry('auth.sign_out'), 'en')).toEqual({ changes: [], facts: [] })
})

it('names the changed fields of an edit, three at most', () => {
  const fields = { additional_info: { from: 'a', to: 'b' }, province: { from: 'Nan', to: 'Phrae' } }
  expect(summary(entry('sample.update', { fields, results: {} }), 'en')).toBe('Edited a sample: Notes, Province')
  expect(summary(entry('sample.update', { fields, results: { AFB1: { from: null, to: '1' }, OTA: { from: null, to: '2' }, ZEA: { from: null, to: '3' } } }), 'en'))
    .toBe('Edited a sample: Notes, Province, AFB1 +2')
  expect(summary(entry('user.update', { email: { from: 'a', to: 'b' }, google_unlinked: true }), 'en')).toBe('Changed an account: Email address, Google link removed')
  expect(summary(entry('account.update', { name: { from: 'a', to: 'b' } }), 'th')).toBe('แก้ไขบัญชีของตนเอง: ชื่อ')
  expect(summary(entry('sample.update', { fields: {} }), 'en')).toBe('Edited a sample')
})

it('knows which actions have one side only', () => {
  expect(['sample.create', 'sample.import_create', 'user.delete', 'sample.update'].map((action) => singleSide(entry(action)))).toEqual(['to', 'to', 'from', null])
})

it('offers details only for what the sentence does not say', () => {
  expect(hasDetails(entry('auth.sign_in', { method: 'google' }), 'en')).toBe(false)
  expect(hasDetails(entry('auth.sign_out', { everywhere: true }), 'en')).toBe(false)
  expect(hasDetails(entry('account.password_change', { was_temporary: true }), 'en')).toBe(true)
  expect(hasDetails(entry('sample.export_records', { format: 'csv', row_count: 1, data_scope: 'own_samples' }), 'en')).toBe(true)
})

/** Every metadata key the backend writes (samples, ingestion, export with its filters, users, auth). */
const written = [
  'fields', 'results', 'results_deleted', 'process', 'test_id', 'notes', 'performed_by', 'toxins_count', 'import_id', 'row_number',
  'format', 'data_scope', 'row_count', 'toxin_columns', 'aborted', 'filters', 'search', 'region', 'province', 'sub_type', 'food_feed_type', 'status', 'sort', 'recorded_by',
  'sample_ids_count', 'from', 'to', 'email', 'name', 'role', 'source', 'is_active', 'google_unlinked', 'expires_at', 'method', 'reason', 'by', 'was_temporary',
  // the fields of a sample
  'recorded_by_id', 'received_at', 'created_at', 'result_units', 'result_notes', 'process_logs',
  'district', 'collection_date', 'purpose', 'sample_type', 'processing_type', 'screening_result', 'collected_by', 'additional_info',
  'removed',
]
/** These hold other keys, so they never appear as a label themselves. */
const containers = new Set(['fields', 'results', 'results_deleted', 'filters', 'process_logs', 'removed'])

it.each(['en', 'th'] as const)('has a label for every metadata field the backend writes (%s)', (locale) => {
  const labels = written.filter((key) => !containers.has(key))
  expect(labels.filter((key) => !(key in auditFieldCopy[locale]))).toEqual([])
})

it('reads every stored code of a known field in Thai', () => {
  const stored: Record<string, unknown[]> = {
    status: ['pending', 'in_progress', 'completed', 'flagged', 'in_analysis'],
    food_feed_type: ['food', 'feed'],
    region: [['Northern', 'Northeastern', 'Central', 'Eastern', 'Western', 'Southern']],
    sort: ['received_at', 'collection_date', 'sample_id', 'region', 'province', 'district', 'food_feed_type', 'status'].flatMap((key) => [`${key}_asc`, `${key}_desc`]),
    purpose: ['research', 'customer'],
    sample_type: ['field', 'market', 'storage', 'export'],
    processing_type: ['raw', 'dried', 'milled', 'processed', 'fermented'],
    screening_result: ['positive', 'negative'],
    process: ['registered', 'preparing', 'prepared', 'analyzing', 'recorded', 'completed'],
    role: ['administrator', 'researcher', 'guest'],
    method: ['password', 'google'],
    reason: ['wrong_password', 'inactive', 'temporary_password_expired', 'no_password'],
    by: ['google_sign_in'],
    source: ['cli', 'api'],
    data_scope: ['own_samples', 'lab_all_samples'],
    recorded_by: ['me'],
  }
  for (const [key, values] of Object.entries(stored)) {
    for (const value of values) {
      const [fact] = describeMetadata(entry('x', { [key]: value }), 'th').facts
      // Region names keep the English spelling in brackets; nothing else may show the stored code.
      expect(fact?.value.replaceAll(/\([^)]*\)/g, ''), `${key} ${String(value)}`).not.toMatch(/[a-z]+_[a-z]+|\b(?:pending|completed|food|feed|raw|field|password|cli|api|researcher|Central)\b/)
      expect(fact?.value, `${key} ${String(value)}`).toMatch(/[ก-๙]|Google/)
    }
  }
})
