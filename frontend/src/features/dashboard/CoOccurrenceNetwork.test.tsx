import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { LocaleProvider } from '../../shared/i18n/LocaleProvider'
import fixture from './__fixtures__/response.json'
import CoOccurrenceNetwork from './CoOccurrenceNetwork'

it('lays out real graph nodes and links without mutating the API response', () => {
  const data = fixture.sections.co_contamination.network
  const before = structuredClone(data)
  render(<LocaleProvider><CoOccurrenceNetwork networkData={{
    nodes: [...data.nodes, { id: 'OTA', label: 'Ochratoxin A', frequency: 3 }],
    links: [...data.links, { source: 'OTA', target: 'Unknown', value: 2 }],
  }} /></LocaleProvider>)
  const graph = screen.getByRole('img', { name: 'Co-occurrence network' })
  expect(graph.querySelectorAll('line')).toHaveLength(1)
  expect(graph.querySelectorAll('circle')).toHaveLength(3)
  expect(graph.querySelector('line title')).toHaveTextContent('AFB1 · DON · 1 Samples')
  expect(data).toEqual(before)
})

it('explains when no connections are available', () => {
  render(<LocaleProvider><CoOccurrenceNetwork networkData={{ nodes: [], links: [] }} /></LocaleProvider>)
  expect(screen.getByText('No data in this section.')).toBeVisible()
  expect(screen.queryByRole('img')).not.toBeInTheDocument()
})
