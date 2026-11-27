import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { expect, it } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import { DashboardGeography } from './DashboardGeography'
import fixture from './__fixtures__/response.json'

it('shares the same drill-down for map and ranking and keeps unmatched provinces in the ranking', async () => {
  const regional = fixture.sections.regional
  const extra = { ...regional.provinces[0], province: 'Unmapped', region: 'Central', sample_count: 5, positive_count: 4,
    positive_pct: 80, dominant_toxin: 'AFB1', dominant_commodity: 'Rice' }
  render(<MemoryRouter initialEntries={['/dashboard']}><LocaleProvider><DashboardGeography
    regional={{ ...regional, provinces: [...regional.provinces, extra] }} query="province=Bangkok&sub_type=Rice" province="Bangkok" />
  </LocaleProvider></MemoryRouter>)

  const map = within(screen.getByRole('region', { name: 'Provincial detections' }))
  expect(map.getByRole('link', { name: 'Bangkok · 33.3%' })).toHaveAttribute('aria-current', 'true')
  expect(map.getByRole('link', { name: 'Bangkok · 33.3%' })).toHaveAttribute('href', '/dashboard?sub_type=Rice')
  expect(map.getByRole('link', { name: 'Bangkok · 33.3%' })).toHaveStyle('--dash-rate: 33.3%')
  expect(map.getByRole('link', { name: 'Chiang Mai · 100%' })).toHaveAttribute('href', '/dashboard?province=Chiang+Mai&sub_type=Rice')
  expect(map.getByRole('link', { name: 'Chiang Mai · 100%' })).not.toHaveAttribute('aria-current')
  expect(map.queryByRole('link', { name: /Unmapped/ })).not.toBeInTheDocument()

  const rank = within(screen.getByRole('region', { name: 'Province ranking' }))
  expect(rank.queryByText('No data in this section.')).not.toBeInTheDocument()
  const links = rank.getAllByRole('link')
  expect(links.map((link) => link.querySelector('strong')?.textContent)).toEqual(['Unmapped', 'Bangkok', 'Chiang Mai'])
  expect(rank.getByRole('link', { name: /^Bangkok/ })).toHaveAttribute('aria-current', 'true')
  expect(rank.getByRole('link', { name: /^Chiang Mai/ })).not.toHaveAttribute('aria-current')
  await userEvent.click(rank.getByText('Regional totals'))
  expect(rank.getByText('3 · 33.3%')).toBeVisible()
})

it('keeps the map and explains when the dataset has no provinces', () => {
  render(<MemoryRouter><LocaleProvider><DashboardGeography
    regional={{ provinces: [], regions: [] }} query="" province="" />
  </LocaleProvider></MemoryRouter>)
  expect(screen.getByRole('region', { name: 'Provincial detections' })).toBeVisible()
  expect(screen.getByText('No data in this section.')).toBeVisible()
  expect(screen.queryByRole('link', { name: /Bangkok/ })).not.toBeInTheDocument()
})

it('links variants of the same boundary to the highest ranked stored value without changing the API filter', () => {
  const row = {
    region: 'Central', sample_count: 3, positive_count: 2, positive_pct: 66.7,
    dominant_toxin: 'AFB1', dominant_commodity: 'Rice',
  }
  const provinces = [
    { ...row, province: 'กรุงเทพมหานคร' },
    { ...row, province: 'Bangkok Metropolis', positive_count: 1, positive_pct: 33.3 },
    { ...row, province: 'Ayutthaya' },
    { ...row, province: 'เชียงใหม่' },
  ]
  render(<MemoryRouter initialEntries={['/dashboard']}><LocaleProvider><DashboardGeography
    regional={{ provinces, regions: [] }} query="" province="" />
  </LocaleProvider></MemoryRouter>)
  const map = within(screen.getByRole('region', { name: 'Provincial detections' }))
  const params = new URLSearchParams({ province: 'กรุงเทพมหานคร' })
  expect(map.getByRole('link', { name: 'กรุงเทพมหานคร · 66.7%' })).toHaveAttribute('href', '/dashboard?' + params)
  expect(map.getByRole('link', { name: 'Ayutthaya · 66.7%' })).toBeVisible()
  expect(map.getByRole('link', { name: 'เชียงใหม่ · 66.7%' })).toBeVisible()
  const rank = within(screen.getByRole('region', { name: 'Province ranking' }))
  expect(rank.getByRole('link', { name: /Bangkok Metropolis/ })).toHaveAttribute('href', '/dashboard?province=Bangkok+Metropolis')
})

it.each(['Bangkok Metropolis', 'กรุงเทพฯ', 'พระนครศรีอยุธยา'])('supports a standalone legacy province alias %s', (province) => {
  const row = {
    province, region: 'Central', sample_count: 3, positive_count: 2, positive_pct: 66.7,
    dominant_toxin: 'AFB1', dominant_commodity: 'Rice',
  }
  render(<MemoryRouter initialEntries={['/dashboard']}><LocaleProvider><DashboardGeography
    regional={{ provinces: [row], regions: [] }} query="" province="" />
  </LocaleProvider></MemoryRouter>)
  const map = within(screen.getByRole('region', { name: 'Provincial detections' }))
  expect(map.getByRole('link', { name: province + ' · 66.7%' })).toHaveAttribute('href', '/dashboard?' + new URLSearchParams({ province }))
})
