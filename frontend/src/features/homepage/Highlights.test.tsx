import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { homeCopy } from './copy'
import { Highlights } from './Highlights'

describe('Highlights', () => {
  it('renders all 3 feature cards with zero-padded indices and all 5 summary metrics', () => {
    render(<Highlights copy={homeCopy.en} />)

    expect(screen.getByRole('heading', { level: 2, name: homeCopy.en.highlights })).toBeInTheDocument()
    const articles = screen.getAllByRole('article')
    expect(articles).toHaveLength(3)
    expect(articles[0]).toHaveTextContent('01')
    expect(articles[0]).toHaveTextContent('University')
    expect(articles[1]).toHaveTextContent('02')
    expect(articles[1]).toHaveTextContent('Interdisciplinary Research')
    expect(articles[2]).toHaveTextContent('03')
    expect(articles[2]).toHaveTextContent('International')

    expect(screen.getByText('18')).toBeInTheDocument()
    expect(screen.getByText('11')).toBeInTheDocument()
    expect(screen.getByText('20+')).toBeInTheDocument()
    for (const label of homeCopy.en.statLabels) {
      expect(screen.getByText(label)).toBeInTheDocument()
    }
  })

  it('renders Thai labels when passed Thai copy', () => {
    render(<Highlights copy={homeCopy.th} />)
    expect(screen.getByRole('heading', { level: 2, name: homeCopy.th.highlights })).toBeInTheDocument()
    expect(screen.getByText('นักวิจัยและนักศึกษา')).toBeInTheDocument()
  })
})

