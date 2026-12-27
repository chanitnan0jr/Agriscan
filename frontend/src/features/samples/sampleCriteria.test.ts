import { describe, expect, it } from 'vitest'
import { clearedSampleFilters, parseSampleCriteria, readSampleID, sampleDetailUrl, sampleEditUrl, sampleExportUrl, sampleStatusUrl, samplesUrl } from './sampleCriteria'

describe('sample URLs', () => {
  it('trims, deduplicates and sorts the values of region, province and variety', () => {
    const criteria = parseSampleCriteria(new URLSearchParams('sub_type=Rice&province=Phrae&region=Northern&region= Central &region=Northern&region=&sub_type=Maize&province=Bangkok'))
    expect(criteria?.toString()).toBe('region=Central&region=Northern&province=Bangkok&province=Phrae&sub_type=Maize&sub_type=Rice')
    expect(parseSampleCriteria(new URLSearchParams('province=Bangkok'))?.toString()).toBe('province=Bangkok')
  })

  it.each(['region', 'province', 'sub_type'])('takes at most 20 distinct values of %s', (field) => {
    const params = new URLSearchParams()
    for (let index = 0; index < 20; index++) params.append(field, `v${index}`)
    params.append(field, 'v0')
    expect(parseSampleCriteria(params)?.getAll(field)).toHaveLength(20)
    params.append(field, 'v20')
    expect(parseSampleCriteria(params)).toBeNull()
  })

  it('keeps every value in record links and drops them all on reset', () => {
    const criteria = new URLSearchParams('region=Central&region=Northern&sort=sample_id_asc')
    for (const link of [sampleDetailUrl, sampleEditUrl, sampleExportUrl]) {
      expect(new URL(link('A', criteria), 'https://example.invalid').searchParams.getAll('region')).toEqual(['Central', 'Northern'])
    }
    expect(clearedSampleFilters(criteria).toString()).toBe('sort=sample_id_asc')
  })

  it('preserves filters and encodes IDs and punctuation separately', () => {
    const criteria = parseSampleCriteria(new URLSearchParams('province= Bangkok &from=2024-02-29&to=2024-02-29&status=completed&food_feed_type=food&sort=sample_id_asc&page=2&page_size=101'))
    expect(criteria?.toString()).toBe('province=Bangkok&food_feed_type=food&status=completed&from=2024-02-29&to=2024-02-29&sort=sample_id_asc&page=2')
    const filtered = new URLSearchParams({ search: 'ข้าว & + %', page: '2' })
    expect(samplesUrl(filtered)).toBe('/samples?search=%E0%B8%82%E0%B9%89%E0%B8%B2%E0%B8%A7+%26+%2B+%25&page=2')
    expect(sampleDetailUrl('A+B', filtered)).toContain('/samples/detail?sample_id=A%2BB&search=')
    expect(samplesUrl(new URLSearchParams())).toBe('/samples')
    expect(sampleStatusUrl(new URLSearchParams('province=Bangkok&page=2&status=flagged'), 'completed')).toBe('/samples?province=Bangkok&status=completed')
    expect(sampleStatusUrl(new URLSearchParams('province=Bangkok&page=2&status=flagged'), '')).toBe('/samples?province=Bangkok')
    expect(parseSampleCriteria(new URLSearchParams('page=1&sort=received_at_desc&page_size=25&ignored=1&search='))?.toString()).toBe('')
    expect(parseSampleCriteria(new URLSearchParams('from=2026-05-01'))?.toString()).toBe('from=2026-05-01')
    expect(parseSampleCriteria(new URLSearchParams('to=2026-05-01'))?.toString()).toBe('to=2026-05-01')
  })

  it.each([
    'region_asc', 'region_desc', 'province_asc', 'province_desc', 'district_asc', 'district_desc',
    'food_feed_type_asc', 'food_feed_type_desc', 'status_asc', 'status_desc',
  ])('accepts the %s sort', (sort) => {
    expect(parseSampleCriteria(new URLSearchParams({ sort }))?.get('sort')).toBe(sort)
  })

  it('ignores obsolete page-size parameters, even when invalid or duplicated', () => {
    expect(parseSampleCriteria(new URLSearchParams('page=2&page_size=-1&page_size=10'))?.toString()).toBe('page=2')
  })

  it('uses the selected record as the ID and preserves the return criteria', () => {
    const id = 'ข้าว/A+B,2569'
    const url = new URL(sampleEditUrl(id, new URLSearchParams('sample_id=other&province=Bangkok&page=2')), 'https://example.invalid')
    expect(url.pathname).toBe('/samples/edit')
    expect(url.searchParams.getAll('sample_id')).toEqual([id])
    expect(readSampleID(url.searchParams)).toBe(id)
    expect(url.searchParams.get('province')).toBe('Bangkok')
    expect(url.searchParams.get('page')).toBe('2')
  })

  it('builds the edit link with the encoded id and the return criteria', () => {
    const url = new URL(sampleEditUrl('A/B+1', new URLSearchParams('sample_id=other&province=Bangkok')), 'https://example.invalid')
    expect(url.pathname).toBe('/samples/edit')
    expect(readSampleID(url.searchParams)).toBe('A/B+1')
    expect(url.searchParams.get('province')).toBe('Bangkok')
  })

  it.each(['', 'sample_id=', 'sample_id=%20', 'sample_id=A&sample_id=B'])('rejects an invalid record selector %s', (query) => {
    expect(readSampleID(new URLSearchParams(query))).toBeNull()
  })

  it.each([
    'page=0', 'page=1.2', 'page=%2B1', 'page=1abc', 'page=99999999999999999',
    'page=2&page=3',
    'from=bad', 'from=2025-02-29', 'from=2026-05-01T00:00:00Z', 'from=x2026-05-01',
    'to=bad', 'from=2025-04-02&to=2025-04-01',
    'food_feed_type=drink', 'status=missing', 'sort=unknown',
    'search=a&search=b', 'status=completed&status=flagged', 'from=2026-05-01&from=2026-05-02', 'food_feed_type=food&food_feed_type=feed',
  ])('rejects %s', (query) => {
    expect(parseSampleCriteria(new URLSearchParams(query))).toBeNull()
  })

  it('accepts repeated sample_type codes from the four fixed values, trimmed, deduplicated and sorted', () => {
    const parsed = parseSampleCriteria(new URLSearchParams('sample_type=%20market%20&sample_type=field&sample_type=field&sample_type=&sample_type=storage&sample_type=export'))
    expect(parsed?.getAll('sample_type')).toEqual(['export', 'field', 'market', 'storage'])
    expect(parsed?.toString()).toBe('sample_type=export&sample_type=field&sample_type=market&sample_type=storage')
    expect(parseSampleCriteria(new URLSearchParams('sample_type=field'))?.toString()).toBe('sample_type=field')
  })

  it.each(['sample_type=bogus', 'sample_type=FIELD', 'sample_type=field&sample_type=bogus', 'sample_type=' + encodeURIComponent('แปลงเพาะปลูก')])(
    'rejects an unknown sample_type %s like an unknown status',
    (query) => {
      expect(parseSampleCriteria(new URLSearchParams(query))).toBeNull()
    },
  )

  it('keeps recorded_by=me and rejects any other recorder value', () => {
    expect(parseSampleCriteria(new URLSearchParams('recorded_by= me '))?.toString()).toBe('recorded_by=me')
    expect(parseSampleCriteria(new URLSearchParams('recorded_by=7'))).toBeNull()
    expect(parseSampleCriteria(new URLSearchParams('recorded_by=ME'))).toBeNull()
    expect(parseSampleCriteria(new URLSearchParams('recorded_by=me&recorded_by=me'))).toBeNull()
    const criteria = parseSampleCriteria(new URLSearchParams('recorded_by=me&sort=sample_id_asc&page=2'))
    expect(criteria).not.toBeNull()
    if (!criteria) return
    expect(clearedSampleFilters(criteria).toString()).toBe('sort=sample_id_asc')
    expect(sampleStatusUrl(criteria, 'completed')).toBe('/samples?recorded_by=me&sort=sample_id_asc&status=completed')
  })

  it('keeps sample_type in record, status and export urls and clears it with the other filters', () => {
    const criteria = parseSampleCriteria(new URLSearchParams('sample_type=market&sample_type=field&sort=sample_id_asc&page=2'))
    expect(criteria).not.toBeNull()
    if (!criteria) return
    for (const link of [sampleDetailUrl, sampleEditUrl, sampleExportUrl]) {
      expect(new URL(link('S-1', criteria), 'https://example.invalid').searchParams.getAll('sample_type')).toEqual(['field', 'market'])
    }
    expect(sampleStatusUrl(criteria, 'completed')).toBe('/samples?sample_type=field&sample_type=market&sort=sample_id_asc&status=completed')
    expect(clearedSampleFilters(criteria).toString()).toBe('sort=sample_id_asc')
  })
})
