import { describe, expect, it } from 'vitest'
import { appCopy } from '../../shared/i18n/locale'
import { homeCopy } from './copy'

describe('homeCopy', () => {
  it('mirrors shared appCopy keys and provides matching non-empty EN/TH schemas with exact tuple lengths', () => {
    expect(Object.keys(homeCopy.th).sort()).toEqual(Object.keys(homeCopy.en).sort())

    for (const locale of ['en', 'th'] as const) {
      const entry = homeCopy[locale]
      expect(entry.university).toBe(appCopy[locale].university)
      expect(entry.overview).toBe(appCopy[locale].overview)
      expect(entry.about).toBe(appCopy[locale].about)
      expect(entry.heroTitle).toHaveLength(2)
      expect(entry.heroWorkflow.steps).toHaveLength(3)
      expect(entry.features).toHaveLength(3)
      expect(entry.statLabels).toHaveLength(5)
    }
  })
})

