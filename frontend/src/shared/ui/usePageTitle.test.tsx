import { readFileSync } from 'node:fs'
import { render } from '@testing-library/react'
import { expect, it } from 'vitest'
import { usePageTitle } from './usePageTitle'

function Page({ title }: { title: string }) {
  usePageTitle(title)
  return null
}

it('names the browser tab after the page, follows a new title, and gives the site title back on leaving', () => {
  const { rerender, unmount } = render(<Page title="Samples" />)
  expect(document.title).toBe('Samples | AgriScan Pro')
  rerender(<Page title="ตัวอย่าง" />)
  expect(document.title).toBe('ตัวอย่าง | AgriScan Pro')
  unmount()
  expect(readFileSync('index.html', 'utf8')).toContain(`<title>${document.title}</title>`)
})

it('holds a delayed Thai and English reload hint in #root, with no inline script or style', () => {
  const html = readFileSync('index.html', 'utf8')
  const css = readFileSync('public/boot-fallback.css', 'utf8')
  expect(html).toContain('<div id="root">')
  expect(html).toContain('<p lang="th">หน้านี้ใช้เวลาโหลดนานกว่าปกติ <a href="">โหลดใหม่</a>')
  expect(html).toContain('This page is taking longer than usual to load. <a href="">Reload</a>')
  expect(html).toContain('href="/boot-fallback.css"')
  expect(html).not.toMatch(/<script(?![^>]*\bsrc=)/)
  expect(html).not.toMatch(/<style[\s>]/)
  expect(html).not.toMatch(/\sstyle=/)
  expect(html).not.toMatch(/\son[a-z]+=/)
  expect(css).toMatch(/animation:[^;]*\d+s/)
  expect(css).toContain('@keyframes')
})
