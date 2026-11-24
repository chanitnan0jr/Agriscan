import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { homeCopy } from './copy'
import { PartnerNetwork } from './PartnerNetwork'

describe('PartnerNetwork', () => {
  it('renders one country list, expands the directory, and updates the sandboxed map', async () => {
    const user = userEvent.setup()
    render(<PartnerNetwork copy={homeCopy.en} locale="en" />)

    const countries = screen.getByRole('region', { name: 'Partner countries' })
    expect(within(countries).getAllByRole('listitem')).toHaveLength(20)
    expect(within(countries).getByRole('button', { name: 'Thailand' })).toBeVisible()
    expect(within(countries).getByText(/BIOTEC · MTEC/)).toBeVisible()

    const toggleBtn = screen.getByRole('button', { name: 'View all partners' })
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByTitle('Partner location map')).not.toBeInTheDocument()

    await user.click(toggleBtn)
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true')
    expect(toggleBtn).toHaveTextContent('Show fewer partners')

    const iframe = screen.getByTitle('Partner location map')
    expect(iframe).toHaveAttribute('sandbox', 'allow-scripts allow-same-origin')
    expect(iframe).toHaveAttribute('referrerpolicy', 'no-referrer')
    const initialParams = new URL(iframe.getAttribute('src') ?? '').searchParams
    expect(initialParams.get('bbox')).toBe('96.6,11,104.6,17')
    expect(initialParams.get('layer')).toBe('mapnik')
    expect(initialParams.get('marker')).toBe('14,100.6')

    const select = screen.getByLabelText('Choose a country to view its partner location.')
    await user.selectOptions(select, 'Japan')
    const japanParams = new URL(iframe.getAttribute('src') ?? '').searchParams
    expect(japanParams.get('bbox')).toBe('134.3,33.2,142.3,39.2')
    expect(japanParams.get('marker')).toBe('36.2,138.3')

    // Invalid option value must be ignored by isPartnerCountry guard
    fireEvent.change(select, { target: { value: 'InvalidCountry' } })
    expect(new URL(iframe.getAttribute('src') ?? '').searchParams.get('marker')).toBe('36.2,138.3')

    const italyBtn = screen.getByRole('button', { name: 'Italy', pressed: false })
    expect(italyBtn).toHaveAttribute('aria-pressed', 'false')
    await user.click(italyBtn)
    expect(italyBtn).toHaveAttribute('aria-pressed', 'true')
    expect(new URL(iframe.getAttribute('src') ?? '').searchParams.get('marker')).toBe('42.8,12.8')

    const biotecLink = screen.getByRole('link', { name: 'BIOTEC' })
    expect(biotecLink).toHaveAttribute('rel', 'noopener noreferrer')
    expect(biotecLink).toHaveAttribute('target', '_blank')
    expect(biotecLink.getAttribute('href')).toContain(encodeURIComponent('BIOTEC NSTDA Thailand Science Park Pathum Thani'))

    await user.click(toggleBtn)
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByTitle('Partner location map')).not.toBeInTheDocument()
  })

  it('localizes the strip, map selector and directory controls in Thai', async () => {
    const user = userEvent.setup()
    render(<PartnerNetwork copy={homeCopy.th} locale="th" />)

    const countries = screen.getByRole('region', { name: 'ประเทศในเครือข่ายพันธมิตร' })
    expect(within(countries).getByRole('button', { name: 'ญี่ปุ่น' })).toBeVisible()
    await user.click(within(countries).getByRole('button', { name: 'ญี่ปุ่น' }))

    const select = screen.getByRole('combobox', { name: 'เลือกประเทศเพื่อดูตำแหน่งของสถาบันพันธมิตร' })
    expect(within(select).getByRole('option', { name: 'ญี่ปุ่น', selected: true })).toBeVisible()
    expect(select).toHaveValue('Japan')
    expect(screen.getByRole('button', { name: 'ญี่ปุ่น', pressed: true })).toBeVisible()
    expect(screen.getByTitle('แผนที่สถาบันพันธมิตร')).toHaveAttribute('src', expect.stringContaining('marker=36.2%2C138.3'))
    expect(screen.getByRole('link', { name: 'Frontier Laboratories' })).toBeVisible()
  })
})
