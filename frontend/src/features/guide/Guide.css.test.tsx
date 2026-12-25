import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'

const workspaceCss = readFileSync(resolve(import.meta.dirname, '../../shared/ui/workspace.css'), 'utf8')
const guideCss = readFileSync(resolve(import.meta.dirname, 'Guide.css'), 'utf8')

const added: HTMLStyleElement[] = []
afterEach(() => {
  for (const style of added.splice(0)) style.remove()
  document.documentElement.classList.remove('app-dark')
})

function inject(css: string, first = false): void {
  const style = document.createElement('style')
  style.textContent = css
  if (first) document.head.prepend(style)
  else document.head.append(style)
  added.push(style)
}

function parsedRules(css: string): CSSRule[] {
  const style = document.createElement('style')
  style.textContent = css
  document.head.append(style)
  const rules = style.sheet ? [...style.sheet.cssRules] : []
  style.remove()
  return rules
}

function screenRules(css: string): string {
  const texts: string[] = []
  for (const rule of parsedRules(css)) {
    if (rule instanceof CSSStyleRule) texts.push(rule.cssText)
    if (rule instanceof CSSMediaRule) {
      for (const inner of rule.cssRules) if (inner instanceof CSSStyleRule) texts.push(inner.cssText)
    }
  }
  return texts.join('\n')
}

function printRules(): string {
  const texts: string[] = []
  for (const rule of parsedRules(guideCss)) {
    if (rule instanceof CSSMediaRule && rule.conditionText === 'print') {
      for (const inner of rule.cssRules) if (inner instanceof CSSStyleRule) texts.push(inner.cssText)
    }
  }
  return texts.join('\n')
}

it('resets table min-widths and sticky cells in print, and print colours beat dark mode without relying on load order', () => {
  document.documentElement.classList.add('app-dark')
  render(
    <div className="ws-shell">
      <main>
        <section className="guide-page">
          <table className="ws-table guide-table">
            <thead><tr><th scope="col">Column</th></tr></thead>
            <tbody><tr><th scope="row">First</th><td>Middle</td><td>Last</td></tr></tbody>
          </table>
        </section>
      </main>
    </div>,
  )
  // Print styles first: specificity alone must beat the screen rules placed after them.
  inject(printRules(), true)
  inject(screenRules(workspaceCss))

  const shell = screen.getByRole('main').parentElement
  if (!shell) throw new Error('shell missing')
  const shellStyle = window.getComputedStyle(shell)
  for (const [name, value] of [['--color-body', 'CanvasText'], ['--color-brand', 'CanvasText'], ['--color-editorial', 'CanvasText'], ['--color-muted', 'CanvasText'], ['--color-canvas', 'Canvas'], ['--color-surface', 'Canvas'], ['--ws-border', 'GrayText']] as const) {
    expect(shellStyle.getPropertyValue(name)).toBe(value)
  }

  const cells = [screen.getByRole('columnheader'), screen.getByRole('rowheader'), screen.getByRole('cell', { name: 'Middle' }), screen.getByRole('cell', { name: 'Last' })]
  for (const cell of cells) {
    expect(window.getComputedStyle(cell).position).toBe('static')
    expect(window.getComputedStyle(cell).minWidth).toBe('0px')
  }
})

it('leaves heading colour to ws-heading instead of a guide-heading colour rule', () => {
  const rules = parsedRules(guideCss).filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule)
  const headingRules = rules.filter((rule) => rule.selectorText === '.guide-heading')
  expect(headingRules.length).toBeGreaterThan(0)
  for (const rule of headingRules) expect(rule.style.getPropertyValue('color')).toBe('')
})

it('hides the built-in details marker on API operation summaries so Safari shows only the marker span', () => {
  render(<div className="ws-shell"><details className="ws-surface api-operation" open><summary>Operation</summary></details></div>)
  inject(screenRules(guideCss))

  const rules = parsedRules(guideCss).filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule)
  const markerRules = rules.filter((rule) => rule.selectorText === '.api-operation > summary::-webkit-details-marker')
  expect(markerRules.map((rule) => rule.style.getPropertyValue('display'))).toEqual(['none'])
  expect(window.getComputedStyle(screen.getByText('Operation')).getPropertyValue('list-style')).toBe('none')
})
