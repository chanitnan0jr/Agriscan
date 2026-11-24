import { describe, expect, it } from 'vitest'
import { institutionMapsQuery, isPartnerCountry, partnerByCountry, partners } from './partners'

describe('partners module', () => {
  it('exposes 20 unique partner countries with valid coordinates and non-empty institutions', () => {
    expect(partners).toHaveLength(20)
    for (const entry of partners) {
      expect(partnerByCountry[entry.country]).toBe(entry)
      expect(entry.flag.length).toBeGreaterThan(0)
      expect(entry.institutions.length).toBeGreaterThan(0)
      expect(entry.lat).toBeGreaterThanOrEqual(-90)
      expect(entry.lat).toBeLessThanOrEqual(90)
      expect(entry.lng).toBeGreaterThanOrEqual(-180)
      expect(entry.lng).toBeLessThanOrEqual(180)
    }
  })

  it('validates partner countries with isPartnerCountry and rejects invalid/prototype keys', () => {
    expect(isPartnerCountry('Thailand')).toBe(true)
    expect(isPartnerCountry('South Korea')).toBe(true)
    expect(isPartnerCountry('Atlantis')).toBe(false)
    expect(isPartnerCountry('')).toBe(false)
    expect(isPartnerCountry('toString')).toBe(false)
    expect(isPartnerCountry('__proto__')).toBe(false)
  })

  it.each([
    ['BIOTEC', 'Thailand', 'BIOTEC NSTDA Thailand Science Park Pathum Thani'],
    ['MTEC', 'Thailand', 'MTEC NSTDA Thailand Science Park Pathum Thani'],
    ['Prince of Songkla University', 'Thailand', 'Prince of Songkla University Hat Yai'],
    ['Mahidol University', 'Thailand', 'Mahidol University Salaya'],
    ['Chulalongkorn University', 'Thailand', 'Chulalongkorn University Bangkok'],
    ['Kasetsart University', 'Thailand', 'Kasetsart University Bangkok'],
    ['Chiang Mai University', 'Thailand', 'Chiang Mai University'],
    ['PTT Oil and Retail Business', 'Thailand', 'PTT Oil and Retail Business Bangkok'],
    ['MDPI Bangkok', 'Thailand', 'MDPI Bangkok Office'],
    ['L’institut Agro Dijon', 'France', 'Institut Agro Dijon'],
    ['A*STAR', 'Singapore', 'A*STAR Biopolis Singapore'],
    ['Hong Kong Baptist University', 'Hong Kong', 'Hong Kong Baptist University Kowloon Tong'],
    ['Ghent University', 'Belgium', 'Ghent University Belgium'],
    ['FoSTAT', 'Thailand', 'FoSTAT Thailand'],
  ] as const)('resolves Google Maps query for %s (%s)', (institution, country, expected) => {
    expect(institutionMapsQuery(institution, country)).toBe(expected)
  })
})

