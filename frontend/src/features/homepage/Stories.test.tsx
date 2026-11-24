import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { homeCopy } from './copy'
import { Stories } from './Stories'
import { news, projects } from './storyData'

describe('Stories', () => {
  it('toggles news detail panel without funder and collapses when clicked again', async () => {
    const user = userEvent.setup()
    render(<Stories copy={homeCopy.en} />)

    const newsDetail = document.getElementById('news-detail')
    expect(newsDetail).not.toBeNull()
    expect(newsDetail).toHaveAttribute('hidden')

    const firstNewsBtn = screen.getByRole('button', { name: news[0].title })
    expect(firstNewsBtn).toHaveAttribute('aria-expanded', 'false')
    expect(firstNewsBtn).toHaveAttribute('aria-controls', 'news-detail')

    await user.click(firstNewsBtn)
    expect(firstNewsBtn).toHaveAttribute('aria-expanded', 'true')
    expect(newsDetail).not.toHaveAttribute('hidden')
    expect(screen.getByRole('heading', { level: 3, name: news[0].title })).toBeInTheDocument()
    expect(newsDetail).not.toHaveTextContent('Funder ·')

    await user.click(firstNewsBtn)
    expect(firstNewsBtn).toHaveAttribute('aria-expanded', 'false')
    expect(newsDetail).toHaveAttribute('hidden')
  })

  it('shows funder detail for project stories and switches between project cards', async () => {
    const user = userEvent.setup()
    render(<Stories copy={homeCopy.th} />)

    const firstProjectBtn = screen.getByRole('button', { name: projects[0].title })
    const secondProjectBtn = screen.getByRole('button', { name: projects[1].title })

    await user.click(firstProjectBtn)
    const detail = document.getElementById('projects-detail')
    expect(detail).not.toBeNull()
    expect(detail).not.toHaveAttribute('hidden')
    expect(detail).toHaveTextContent('แหล่งทุน · IAEA')

    await user.click(secondProjectBtn)
    expect(firstProjectBtn).toHaveAttribute('aria-expanded', 'false')
    expect(secondProjectBtn).toHaveAttribute('aria-expanded', 'true')
    expect(detail).toHaveTextContent('แหล่งทุน · PMU-B')
  })
})

