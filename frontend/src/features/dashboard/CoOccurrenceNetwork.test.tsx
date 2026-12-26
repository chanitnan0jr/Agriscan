import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import fixture from './__fixtures__/response.json'
import CoOccurrenceNetwork from './CoOccurrenceNetwork'

function pointOf(transform: string | null) {
  const match = /^translate\((-?[\d.]+),(-?[\d.]+)\)$/.exec(transform ?? '')
  if (!match) throw new Error('unexpected transform: ' + transform)
  return { x: Number(match[1]), y: Number(match[2]) }
}

it('lays out real graph nodes and links without mutating the API response', () => {
  const data = fixture.sections.co_contamination.network
  const before = structuredClone(data)
  render(<LocaleProvider><CoOccurrenceNetwork networkData={{
    nodes: [...data.nodes, { id: 'OTA', label: 'Ochratoxin A', frequency: 3 }, { id: 'ZEA', label: 'Zearalenone', frequency: 2 }],
    links: [...data.links, { source: 'OTA', target: 'Unknown', value: 2 }],
  }} /></LocaleProvider>)
  const graph = screen.getByRole('img', { name: 'Co-occurrence network' })

  // Only the link whose target is a known node renders, and its width grows with the count.
  const lines = graph.querySelectorAll('line')
  expect(lines).toHaveLength(1)
  expect(lines[0]).toHaveAttribute('stroke', 'var(--dashboard-chart-axis)')
  expect(lines[0]).toHaveAttribute('stroke-width', '3')
  expect(lines[0]).toHaveAttribute('stroke-opacity', '0.7')

  // Radii grow with frequency (20 + 24 * freq / maxFreq) and cycle six node colours.
  // The isolated ZEA node is dropped from the layout (it is attached to no link).
  const circles = graph.querySelectorAll('circle')
  expect(circles).toHaveLength(3)
  expect(Array.from(circles).map((c) => c.getAttribute('r'))).toEqual(['28', '28', '44'])
  expect(Array.from(circles).every((c) => c.getAttribute('stroke') === 'var(--color-surface)')).toBe(true)
  expect(Array.from(circles).map((c) => c.getAttribute('fill'))).toEqual([
    'var(--dashboard-chart-node-1)', 'var(--dashboard-chart-node-2)', 'var(--dashboard-chart-node-3)',
  ])

  // Force layout lands nodes at deterministic positions, clamped inside the viewBox.
  const groups = graph.querySelectorAll('g[transform]')
  const points = Array.from(groups).map((g) => pointOf(g.getAttribute('transform')))
  expect(points[0]?.x).toBeCloseTo(344.2461, 3)
  expect(points[0]?.y).toBeCloseTo(279.1899, 3)
  expect(points[1]?.x).toBeCloseTo(207.5008, 3)
  expect(points[1]?.y).toBeCloseTo(321.3046, 3)
  // The largest node is clamped to its own radius against the top edge.
  expect(points[2]?.x).toBeCloseTo(198.2531, 3)
  expect(points[2]?.y).toBeCloseTo(44, 3)

  // Link endpoints sit on the laid-out nodes and the tooltip carries the real names.
  expect(lines[0]).toHaveAttribute('x1', String(points[0]?.x))
  expect(lines[0]).toHaveAttribute('y1', String(points[0]?.y))
  expect(graph.querySelector('line title')).toHaveTextContent('AFB1 · DON · 1 samples')
  expect(data).toEqual(before)
})

it('drops a link when its target is not a known node', () => {
  render(<LocaleProvider><CoOccurrenceNetwork networkData={{
    nodes: [{ id: 'AFB1', label: 'Aflatoxin B1', frequency: 1 }],
    links: [{ source: 'AFB1', target: 'DON', value: 1 }],
  }} /></LocaleProvider>)
  const graph = screen.getByRole('img', { name: 'Co-occurrence network' })
  expect(graph.querySelectorAll('line')).toHaveLength(0)
  expect(graph.querySelectorAll('circle')).toHaveLength(1)
})

it('clamps the force layout inside the viewBox at every edge', () => {
  const n = 30
  const nodes = Array.from({ length: n }, (_, index) => ({ id: 'N' + index, label: 'N' + index, frequency: 1 }))
  const links = Array.from({ length: n - 1 }, (_, index) => ({ source: 'N' + index, target: 'N' + (index + 1), value: 1 }))
  render(<LocaleProvider><CoOccurrenceNetwork networkData={{ nodes, links }} /></LocaleProvider>)
  const graph = screen.getByRole('img', { name: 'Co-occurrence network' })
  const points = Array.from(graph.querySelectorAll('g[transform]')).map((g) => {
    const match = /^translate\((-?[\d.]+),(-?[\d.]+)\)$/.exec(g.getAttribute('transform') ?? '')
    if (!match) throw new Error('unexpected transform: ' + g.getAttribute('transform'))
    return { x: Number(match[1]), y: Number(match[2]) }
  })
  const xs = points.map((p) => p.x)
  const ys = points.map((p) => p.y)
  expect(Math.max(...xs)).toBeCloseTo(456, 3)
  expect(Math.max(...ys)).toBeCloseTo(376, 3)
  expect(Math.min(...xs)).toBeCloseTo(44, 3)
  expect(Math.min(...ys)).toBeCloseTo(44, 3)
})

it('draws node names with the theme node-ink token instead of white', () => {
  render(<LocaleProvider><CoOccurrenceNetwork networkData={fixture.sections.co_contamination.network} /></LocaleProvider>)
  const graph = screen.getByRole('img', { name: 'Co-occurrence network' })
  const labels = [...graph.querySelectorAll('text')]
  expect(labels.map((el) => el.textContent)).toEqual(['AFB1', 'DON'])
  for (const label of labels) {
    expect(label.getAttribute('fill')).toBe('var(--dashboard-chart-node-ink)')
    // An edge in the colour of the circle, below the letters: a long code is wider than a small circle.
    expect(label).toHaveAttribute('stroke', label.parentElement?.querySelector('circle')?.getAttribute('fill'))
    expect(label).toHaveAttribute('paint-order', 'stroke')
  }
})

it('explains when no connections are available', () => {
  render(<LocaleProvider><CoOccurrenceNetwork networkData={{ nodes: [], links: [] }} /></LocaleProvider>)
  expect(screen.getByText('No co-occurrence detected')).toBeVisible()
  expect(screen.getByText('No sample contains two or more of the selected toxins together.')).toBeVisible()
  expect(screen.queryByRole('img', { name: 'Co-occurrence network' })).not.toBeInTheDocument()
})
