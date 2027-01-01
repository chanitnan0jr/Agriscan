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

const usersCss = readFileSync(resolve(import.meta.dirname, '../../features/users/Users.css'), 'utf8')
const homepage = readFileSync(resolve(src, 'features/homepage/PartnerNetwork.tsx'), 'utf8')
const mapSelect = readFileSync(resolve(src, 'features/dashboard/RegionalRiskMap.tsx'), 'utf8')

it('draws one chevron on every workspace select, including hover and focus, in light and dark', () => {
  const rule = /^(select:is\(\.ws-field, \.ws-control\),[^{]*)\{([^}]*)\}/m.exec(workspaceCss)
  const selectors = rule?.[1]?.split(',\n').map((selector) => selector.trim())
  // On a page `.ws-page .ws-field:focus` sets the whole background, and `.ws-control:hover` does everywhere.
  const fields = 'select:is(.ws-field, .ws-control)'
  expect(selectors).toEqual([fields, `${fields}:is(:hover, :focus)`, `.ws-page ${fields}`, `.ws-page ${fields}:is(:hover, :focus)`])
  expect(rule?.[2]).toContain('appearance: none;')
  expect(rule?.[2]).toContain('background-image: var(--ws-select-chevron);')
  const strokes = [...workspaceCss.matchAll(/--ws-select-chevron: url\("data:image\/svg\+xml,[^"]*stroke='%23(\w+)'/g)].map(([, stroke]) => stroke)
  expect(strokes).toEqual(['6e6763', '9e938c'])
})

it('leaves the homepage country list and the dashboard map list their own look', () => {
  expect(homepage).toMatch(/<select/)
  expect(homepage).not.toMatch(/<select[\s\S]*?className="[^"]*ws-field/)
  expect(mapSelect).toMatch(/<select/)
  expect(mapSelect).not.toMatch(/ws-field/)
  expect(mapSelect).toMatch(/db-map-pill/)
})

it('drops the Users chevrons and the role-select layout hook that nothing uses', () => {
  expect(usersCss).not.toMatch(/data:image\/svg\+xml/)
  expect(usersCss).not.toMatch(/:has\(select\[name="role"\]\)/)
  expect(usersCss).not.toMatch(/users-filter-label/)
})
