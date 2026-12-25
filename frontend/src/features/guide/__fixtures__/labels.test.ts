import { expect, it } from 'vitest'
import { labels } from './labels'

it('reads every group label as group.key and gives the import limit', () => {
  expect(labels.form.addSample).toBe('form.addSample')
  expect(labels.imports.preview).toBe('imports.preview')
  expect(labels.dashboard.smallGroupNote).toBe('dashboard.smallGroupNote')
  expect(labels.maxImportMiB).toBe(7)
})
