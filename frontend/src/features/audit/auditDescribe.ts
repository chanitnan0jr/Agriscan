import { isRecord } from '../../shared/api/client'
import { formatDate, formatDateTime } from '../../shared/i18n/date'
import { roleLabel, type Locale } from '../../shared/i18n/locale'
import { choiceCopy, foodCopy, noteText, regionNames, sortCopy, stateLabel, statusCopy } from '../../shared/i18n/sampleLabels'
import type { AuditEntry } from './auditApi'
import { auditActionCopy, auditCodeCopy, auditCopy, auditFieldCopy, translate } from './auditCopy'

export type Change = { readonly key: string; readonly label: string; readonly from: string; readonly to: string }
export type Fact = { readonly key: string; readonly label: string; readonly value: string }

export function isFailedSignIn(entry: AuditEntry): boolean {
  return entry.action === 'auth.sign_in_failed'
}

/** Who did it. An account that ever acted cannot be deleted, so an empty actor was never an account. */
export function personName(entry: AuditEntry, locale: Locale): string {
  if (entry.actor) return entry.actor.name
  const t = auditCopy[locale]
  if (isFailedSignIn(entry)) return t.notSignedIn
  return entry.metadata['source'] === 'cli' ? t.commandLine : t.system
}

type Formatter = (value: unknown, locale: Locale) => string

const lookup = (table: Readonly<Record<Locale, Readonly<Record<string, string>>>>): Formatter =>
  (value, locale) => translate(table[locale], String(value))

const choice = (field: keyof (typeof choiceCopy)['en']): Formatter =>
  (value, locale) => translate(choiceCopy[locale][field], String(value))

/** An account named only by its number, as the copy of a deleted sample does. */
const accountNumber: Formatter = (value, locale) => auditCopy[locale].userNumber.replace('{id}', String(value))

/** How the stored value of a known field reads; every other field shows the value itself. */
const formatters: Readonly<Record<string, Formatter>> = {
  // Export filters can also ask for "in_analysis", which no single sample has.
  status: (value, locale) => translate({ ...auditCodeCopy[locale], ...statusCopy[locale] }, String(value)),
  food_feed_type: lookup(foodCopy),
  region: lookup(regionNames),
  sort: lookup(sortCopy),
  purpose: choice('purpose'),
  sample_type: choice('sample_type'),
  processing_type: choice('processing_type'),
  screening_result: choice('screening_result'),
  process: (value, locale) => stateLabel(locale, String(value)),
  role: (value, locale) => roleLabel(String(value), locale),
  is_active: (value, locale) => (value === true ? auditCopy[locale].active : auditCopy[locale].inactive),
  collection_date: (value) => formatDate(String(value)),
  from: (value) => formatDate(String(value)),
  to: (value) => formatDate(String(value)),
  expires_at: (value) => formatDateTime(String(value)),
  received_at: (value) => formatDateTime(String(value)),
  created_at: (value) => formatDateTime(String(value)),
  recorded_by: lookup(auditCodeCopy),
  recorded_by_id: accountNumber,
  conducted_by_id: accountNumber,
  notes: (value, locale) => noteText(locale, String(value)),
  method: lookup(auditCodeCopy),
  reason: lookup(auditCodeCopy),
  by: lookup(auditCodeCopy),
  source: lookup(auditCodeCopy),
  data_scope: lookup(auditCodeCopy),
  format: (value) => String(value).toUpperCase(),
}

function formatValue(key: string, value: unknown, locale: Locale): string {
  const t = auditCopy[locale]
  if (value === null || value === undefined || value === '') return t.none
  if (Array.isArray(value)) return value.map((item) => formatValue(key, item, locale)).join(', ')
  if (isRecord(value)) return Object.entries(value).map(([name, item]) => `${name}: ${formatValue(name, item, locale)}`).join(', ')
  const format = formatters[key]
  if (format) return format(value, locale)
  if (typeof value === 'boolean') return value ? t.yes : t.no
  return String(value)
}

function isDiff(value: unknown): value is { from: unknown; to: unknown } {
  return isRecord(value) && 'from' in value && 'to' in value
}

function change(key: string, label: string, from: unknown, to: unknown, locale: Locale): Change {
  return { key: label, label, from: formatValue(key, from, locale), to: formatValue(key, to, locale) }
}

/** Metadata keys that hold a set of changes rather than one value. */
function nestedChanges(key: string, value: Record<string, unknown>, locale: Locale): Change[] | null {
  const labels: Readonly<Record<string, string>> = auditFieldCopy[locale]
  const { deletedResult } = auditCopy[locale]
  if (key === 'results_deleted') {
    return Object.entries(value).map(([code, result]) => change(code, code, result, deletedResult, locale))
  }
  if (key !== 'fields' && key !== 'results') return null
  return Object.entries(value).map(([name, diff]) => {
    // Toxin codes are labels already; sample fields are translated.
    const label = key === 'fields' ? translate(labels, name) : name
    if (!isDiff(diff)) return change(name, label, null, diff, locale)
    // A result without a new value was removed in the edit form; a field without one was cleared.
    return change(name, label, diff.from, key === 'results' && diff.to === null ? deletedResult : diff.to, locale)
  })
}

/** What a deleted process step says, in order; the labelled parts would not explain themselves. */
const stepParts = ['created_at', 'conducted_by_id', 'performed_by', 'test_id', 'notes'] as const
const labelledStepParts: ReadonlySet<string> = new Set(['performed_by', 'test_id'])

function stepChanges(steps: readonly unknown[], locale: Locale): Change[] {
  const labels: Readonly<Record<string, string>> = auditFieldCopy[locale]
  return steps.filter(isRecord).map((step, index) => {
    const from = stepParts.filter((part) => step[part] !== undefined && step[part] !== '').map((part) => {
      const text = formatValue(part, step[part], locale)
      return labelledStepParts.has(part) ? `${translate(labels, part)}: ${text}` : text
    }).join(' · ')
    const label = `${auditFieldCopy[locale].process} · ${formatValue('process', step['state'], locale)}`
    return { key: `${label} ${index}`, label, from, to: auditCopy[locale].none }
  })
}

/** A created or deleted thing has only one side; the panel then shows a single "Value" column of that side. */
export function singleSide(entry: AuditEntry): 'from' | 'to' | null {
  if (entry.action.endsWith('.delete')) return 'from'
  return entry.action.endsWith('create') ? 'to' : null
}

/** Splits an entry's metadata into old-to-new rows and plain facts. Unknown keys show as they are; rows empty on both sides do not. */
export function describeMetadata(entry: AuditEntry, locale: Locale): { changes: Change[]; facts: Fact[] } {
  const labels: Readonly<Record<string, string>> = auditFieldCopy[locale]
  const changes: Change[] = []
  const facts: Fact[] = []
  const fact = (key: string, value: unknown) => {
    if (value !== null && value !== '') facts.push({ key, label: translate(labels, key), value: formatValue(key, value, locale) })
  }
  for (const [key, value] of Object.entries(entry.metadata)) {
    const nested = isRecord(value) && !Array.isArray(value) ? nestedChanges(key, value, locale) : null
    if (nested) changes.push(...nested)
    else if (key === 'process_logs' && Array.isArray(value)) changes.push(...stepChanges(value, locale))
    else if (key === 'removed' && isRecord(value)) changes.push(...stepChanges([value], locale))
    // Before the diff test: export filters have `from` and `to` too, and they are a date range, not a change.
    else if (key === 'filters' && isRecord(value)) Object.entries(value).forEach(([name, item]) => fact(name, item))
    else if (isDiff(value)) changes.push(change(key, translate(labels, key), value.from, value.to, locale))
    else fact(key, value)
  }
  const { none } = auditCopy[locale]
  return { changes: changes.filter((row) => row.from !== none || row.to !== none), facts }
}

/** Metadata that an action's sentence already says in full. */
const saidInSentence: Readonly<Record<string, readonly string[]>> = {
  'auth.sign_in': ['method'],
  'auth.sign_in_failed': ['method', 'reason'],
  'auth.sign_out': ['everywhere'],
  'account.temporary_password_cleared': ['by'],
}

/** Whether opening the row would show anything the sentence does not. */
export function hasDetails(entry: AuditEntry, locale: Locale): boolean {
  const { changes, facts } = describeMetadata(entry, locale)
  const said = saidInSentence[entry.action] ?? []
  return changes.length > 0 || facts.some((fact) => !said.includes(fact.key))
}

/** Edits say which fields: the first three, then how many more. */
const namesFields: ReadonlySet<string> = new Set(['sample.update', 'user.update', 'account.update'])
const NAMED_FIELDS = 3

function changedFields(entry: AuditEntry, locale: Locale): string {
  const { changes, facts } = describeMetadata(entry, locale)
  const names = [...changes.map((row) => row.label), ...facts.filter((fact) => fact.key === 'google_unlinked').map((fact) => fact.label)]
  if (names.length === 0) return ''
  const more = names.length > NAMED_FIELDS ? ` +${names.length - NAMED_FIELDS}` : ''
  return `: ${names.slice(0, NAMED_FIELDS).join(', ')}${more}`
}

/** Metadata that is only ever `true` and ends the sentence. */
const sentenceEndings = ['aborted', 'everywhere'] as const

/** One plain sentence; an action this build does not know shows its code. */
export function summary(entry: AuditEntry, locale: Locale): string {
  const template = (auditActionCopy[locale] as Readonly<Record<string, string>>)[entry.action]
  if (!template) return entry.action
  const { method, reason, process, format, row_count } = entry.metadata
  const values: Readonly<Record<string, string>> = {
    method: formatValue('method', method, locale),
    reason: formatValue('reason', reason, locale),
    step: formatValue('process', isDiff(process) ? (entry.action === 'sample.process_step_back' ? process.from : process.to) : null, locale),
    format: formatValue('format', format, locale),
    rows: formatValue('row_count', row_count, locale),
  }
  const text = template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key]))
  if (namesFields.has(entry.action)) return text + changedFields(entry, locale)
  const ending = sentenceEndings.find((key) => entry.metadata[key] === true)
  return ending ? `${text} · ${auditFieldCopy[locale][ending]}` : text
}
