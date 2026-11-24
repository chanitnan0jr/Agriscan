import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { homeCopy } from './copy'
import { Stories } from './Stories'
import { news, projects } from './storyData'

describe('Stories', () => {
  it.each(['en', 'th'] as const)('shows news, projects, and funding on the homepage in %s', (locale) => {
    const copy = homeCopy[locale]
    render(<Stories copy={copy} locale={locale} />)

    const newsSection = within(screen.getByRole('region', { name: copy.news }))
    const projectsSection = within(screen.getByRole('region', { name: copy.projects }))
    expect(newsSection.getAllByRole('article')).toHaveLength(3)
    expect(projectsSection.getAllByRole('article')).toHaveLength(3)

    for (const item of news) {
      const { title, date, body } = item.copy[locale]
      expect(newsSection.getByRole('heading', { level: 3, name: title })).toBeVisible()
      expect(newsSection.getByText(date)).toBeVisible()
      expect(newsSection.getByText(body)).toBeVisible()
    }

    for (const item of projects) {
      const { title, date, body } = item.copy[locale]
      expect(projectsSection.getByRole('heading', { level: 3, name: title })).toBeVisible()
      expect(projectsSection.getByText(date)).toBeVisible()
      expect(projectsSection.getByText(body)).toBeVisible()
      expect(projectsSection.getByText(copy.funder + ' · ' + item.funder)).toBeVisible()
    }

    expect(newsSection.queryByText(new RegExp(copy.funder))).not.toBeInTheDocument()
  })
})
