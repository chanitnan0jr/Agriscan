import { describe, expect, it } from 'vitest'
import { news, projects } from './storyData'

describe('storyData', () => {
  it('provides 3 news items with kind="news" and positive image dimensions', () => {
    expect(news).toHaveLength(3)
    for (const item of news) {
      expect(item.kind).toBe('news')
      for (const { date, title, body } of Object.values(item.copy)) {
        expect(date.trim()).not.toBe('')
        expect(title.trim()).not.toBe('')
        expect(body.trim()).not.toBe('')
      }
      expect(item.copy.th.title).not.toBe(item.copy.en.title)
      expect(item.width).toBeGreaterThan(0)
      expect(item.height).toBeGreaterThan(0)
    }
  })

  it('provides 3 project items with kind="project", funder, and positive image dimensions', () => {
    expect(projects).toHaveLength(3)
    for (const item of projects) {
      expect(item.kind).toBe('project')
      expect(item.funder.length).toBeGreaterThan(0)
      expect(item.width).toBeGreaterThan(0)
      expect(item.height).toBeGreaterThan(0)
    }
  })
})

