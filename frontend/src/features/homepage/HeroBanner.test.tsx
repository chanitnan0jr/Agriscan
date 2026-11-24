import { render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { describe, expect, it } from 'vitest'
import { homeCopy } from './copy'
import { HeroBanner } from './HeroBanner'

describe('HeroBanner', () => {
  it('renders hero heading, CTA links, workflow steps, image dimensions, and attaches section ref', () => {
    const sectionRef = createRef<HTMLElement>()
    render(<HeroBanner copy={homeCopy.en} ref={sectionRef} />)

    expect(sectionRef.current).toBeInstanceOf(HTMLElement)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Unleash Global Food Security')
    expect(screen.getByRole('link', { name: /Explore the platform/i })).toHaveAttribute('href', '#about')
    expect(screen.getByRole('link', { name: /Discover more/i })).toHaveAttribute('href', '#highlights')

    const steps = screen.getAllByRole('listitem')
    expect(steps).toHaveLength(3)
    expect(steps[0]).toHaveTextContent('01')
    expect(steps[0]).toHaveTextContent('Rice samples')
    expect(steps[2]).toHaveTextContent('03')
    expect(steps[2]).toHaveTextContent('Research dashboard')

    const heroImg = screen.getByAltText(homeCopy.en.heroImageAlt)
    expect(heroImg).toHaveAttribute('width', '1440')
    expect(heroImg).toHaveAttribute('height', '1080')
  })

  it('renders Thai copy accurately', () => {
    render(<HeroBanner copy={homeCopy.th} ref={null} />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('ปลดล็อก ความมั่นคงทางอาหารระดับโลก')
    expect(screen.getByText('มหาวิทยาลัยธรรมศาสตร์')).toBeInTheDocument()
  })
})

