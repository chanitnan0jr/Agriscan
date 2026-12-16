import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { StatStrip } from './StatStrip'

it('pairs each label with its value, shows a dash while missing, and links the footnote', () => {
  render(<StatStrip note="On this page" stats={[{ label: 'Total', value: 30 }, { label: 'Zero', value: 0 }, { label: 'Flagged', value: undefined }]} />)
  const terms = screen.getAllByRole('term')
  expect(terms.map((term) => [term.textContent, term.nextElementSibling?.textContent])).toEqual([['Total', '30'], ['Zero', '0'], ['Flagged', '—']])
  const list = terms[0]?.closest('dl')
  expect(list).toHaveAccessibleDescription('On this page')
})

it('renders no footnote or description without a note', () => {
  render(<StatStrip stats={[{ label: 'Total', value: 1 }]} />)
  const list = screen.getByRole('term').closest('dl')
  expect(list).not.toHaveAttribute('aria-describedby')
  expect(list?.parentElement?.querySelector('p')).toBeNull()
})
