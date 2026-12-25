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
