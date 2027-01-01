import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'

const src = resolve(import.meta.dirname, '../..')
const workspaceCss = readFileSync(resolve(import.meta.dirname, 'workspace.css'), 'utf8')
const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((name) => /\.(css|tsx)$/.test(name) && !name.includes('.test.'))

/** What the first rule with this selector declares: name to value. */
function declared(selector: string) {
  const block = new RegExp(`^${selector} \\{([^}]*)\\}`, 'm').exec(workspaceCss)?.[1] ?? ''
  return new Map([...block.matchAll(/(--ws-[\w-]+): ([^;]+);/g)].map(([, name = '', value = '']) => [name, value]))
}

it('declares every --ws- colour at the root, because the homepage opens dialogs outside .ws-shell', () => {
  const used = new Set(files.flatMap((name) => readFileSync(resolve(src, name), 'utf8').match(/(?<=var\()--ws-[\w-]+/g) ?? []))
  expect(used.size).toBeGreaterThan(4)
  const root = declared(':root')
  expect([...used].filter((name) => !root.has(name))).toEqual([])
})

it('gives the primary button a solid colour in both themes, and white text', () => {
  const light = declared(':root')
  const dark = declared('\\.app-dark')
  for (const name of ['--ws-primary-bg', '--ws-primary-hover']) {
    expect(light.get(name)).toMatch(/^#[0-9a-f]{6}$/)
    expect(dark.get(name)).toMatch(/^#[0-9a-f]{6}$/)
    expect(dark.get(name)).not.toBe(light.get(name))
  }
  expect(light.get('--ws-primary-ink')).toBe('#ffffff')
})

it('gives fields and buttons the same corners, on a page and in the sign-in dialog outside one', () => {
  const rules = [...workspaceCss.matchAll(/^((?:\.ws-page )?\.ws-(?:field|control)(?:\.ws-primary)?) \{([^}]*)\}/gm)]
  const corners = rules.flatMap(([, selector, body = '']) => [...body.matchAll(/border-radius: ([^;]+);/g)].map(([, radius]) => [selector, radius]))
  expect(corners).toEqual([['.ws-field', '6px'], ['.ws-control', '6px']])
})
