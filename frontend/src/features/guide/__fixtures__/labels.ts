import type { GuideLabels } from '../guideContent'

/** Every name reads as "group.key", so a test can see which label the guide quotes. */
const group = (name: string) => new Proxy({}, { get: (_, key) => `${name}.${String(key)}` })

export const labels: GuideLabels = {
  ...Object.fromEntries(['samples', 'form', 'imports', 'process', 'account', 'users', 'audit', 'dashboard'].map((name) => [name, group(name)])),
  maxImportMiB: 7,
} as GuideLabels
