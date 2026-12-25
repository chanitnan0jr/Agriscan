import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { homeCopy } from './copy'
import { HeroBanner } from './HeroBanner'

function renderHero(props: Parameters<typeof HeroBanner>[0]) {
  return render(<MemoryRouter><HeroBanner {...props} /></MemoryRouter>)
}

describe('HeroBanner', () => {
  it('renders default dashboard CTA, clickable workflow steps, and image dimensions', () => {
    renderHero({ copy: homeCopy.en })

    expect(screen.getByRole('region', { name: /Unleash Global Food Security/ })).toBeInTheDocument()
    expect(screen.getByText(homeCopy.en.heroEyebrow)).toBeVisible()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Unleash Global Food Security')
    expect(screen.getByRole('link', { name: /Explore Public Dashboard/i })).toHaveAttribute('href', '/dashboard')
    expect(screen.getByRole('link', { name: /Discover more/i })).toHaveAttribute('href', '#highlights')
    expect(screen.queryByRole('button', { name: 'Researcher Sign In' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Open Lab Workspace' })).not.toBeInTheDocument()

    const steps = screen.getAllByRole('listitem')
    expect(steps).toHaveLength(3)
    expect(screen.getByRole('link', { name: /Register & Track Samples/ })).toHaveAttribute('href', '/samples')
    expect(screen.getByRole('link', { name: /41-Toxin LC-MS\/MS Results/ })).toHaveAttribute('href', '/samples')
    expect(screen.getByRole('link', { name: /Surveillance Dashboard/ })).toHaveAttribute('href', '/dashboard')

    const heroImg = screen.getByAltText(homeCopy.en.heroImageAlt)
    expect(heroImg).toHaveAttribute('width', '1440')
    expect(heroImg).toHaveAttribute('height', '1080')
  })

  it('renders dashboard CTA and triggers Researcher Sign In for guests', async () => {
    const user = userEvent.setup()
    const onOpenSignIn = vi.fn()
    renderHero({ copy: homeCopy.en, dashboardPath: '/dashboard', onOpenSignIn })

    expect(screen.getByRole('link', { name: /Explore Public Dashboard/ })).toHaveAttribute('href', '/dashboard')
    await user.click(screen.getByRole('button', { name: 'Researcher Sign In' }))
    expect(onOpenSignIn).toHaveBeenCalledTimes(1)
  })

  it('renders Open Lab Workspace link instead of sign-in when samplesPath is provided', () => {
    renderHero({ copy: homeCopy.en, dashboardPath: '/custom-dash', samplesPath: '/samples', onOpenSignIn: vi.fn() })

    expect(screen.getByRole('link', { name: /Explore Public Dashboard/ })).toHaveAttribute('href', '/custom-dash')
    expect(screen.getByRole('link', { name: 'Open Lab Workspace' })).toHaveAttribute('href', '/samples')
    expect(screen.queryByRole('button', { name: 'Researcher Sign In' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Surveillance Dashboard/ })).toHaveAttribute('href', '/custom-dash')
  })

  it('renders Thai copy accurately', () => {
    renderHero({ copy: homeCopy.th })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('ปลดล็อก ความมั่นคงทางอาหารระดับโลก')
    expect(screen.getByText(homeCopy.th.heroEyebrow)).toBeVisible()
    expect(screen.queryByText('CoE-GFS')).not.toBeInTheDocument()
  })
})
