import { describe, expect, it } from 'vitest'
import { institutionMapsQuery, isPartnerCountry, partnerByCountry, partnerMapUrl, partners } from './partners'

describe('partners module', () => {
  it('exposes 20 unique partner countries with valid coordinates and non-empty institutions', () => {
    expect(partners).toHaveLength(20)
    for (const entry of partners) {
      expect(partnerByCountry[entry.country]).toBe(entry)
      expect(entry.thaiName).toMatch(/[ก-๙]/)
      expect(entry.flag.length).toBeGreaterThan(0)
      expect(entry.institutions.length).toBeGreaterThan(0)
      expect(entry.lat).toBeGreaterThanOrEqual(-90)
      expect(entry.lat).toBeLessThanOrEqual(90)
      expect(entry.lng).toBeGreaterThanOrEqual(-180)
      expect(entry.lng).toBeLessThanOrEqual(180)
    }
  })

  it('lists the University of British Columbia with Canadian partners', () => {
    expect(partnerByCountry.Canada.institutions).toContain('University of British Columbia')
    expect(partnerByCountry['United States'].institutions).not.toContain('University of British Columbia')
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

  it('builds OpenStreetMap embed URL with exact bounding box, layer, and marker coordinates', () => {
    const url = new URL(partnerMapUrl('Thailand'))
    expect(`${url.origin}${url.pathname}`).toBe('https://www.openstreetmap.org/export/embed.html')
    expect(url.searchParams.get('bbox')).toBe('96.6,11,104.6,17')
    expect(url.searchParams.get('layer')).toBe('mapnik')
    expect(url.searchParams.get('marker')).toBe('14,100.6')

    const usUrl = new URL(partnerMapUrl('United States'))
    expect(usUrl.searchParams.get('bbox')).toBe('-124.5,40.9,-116.5,46.9')
    expect(usUrl.searchParams.get('marker')).toBe('43.9,-120.5')
  })
})

