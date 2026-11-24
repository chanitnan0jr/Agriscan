import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { homeCopy } from './copy'
import { PartnerNetwork } from './PartnerNetwork'

describe('PartnerNetwork', () => {
  it('renders marquee tracks with accessible hidden duplicate, expands directory, and updates sandboxed OpenStreetMap bbox/layer/marker', async () => {
    const user = userEvent.setup()
    const { container } = render(<PartnerNetwork copy={homeCopy.en} />)

    // Verify marquee renders 2 tracks: first visible (20 articles), second aria-hidden="true"
    const track = container.querySelector('.home-marquee-track')
    if (!track) throw new Error('expected marquee track')
    expect(track.children).toHaveLength(2)
    expect(track.children[0]).toHaveAttribute('aria-hidden', 'false')
    expect(track.children[1]).toHaveAttribute('aria-hidden', 'true')
    const visibleArticles = screen.getAllByRole('article')
    expect(visibleArticles).toHaveLength(20)
    expect(visibleArticles[0]).toHaveTextContent('🇹🇭')
    expect(visibleArticles[0]).toHaveTextContent('Thailand')
    expect(visibleArticles[0]).toHaveTextContent('BIOTEC · MTEC')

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

    const italyBtn = screen.getByRole('button', { name: 'Italy' })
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
})

