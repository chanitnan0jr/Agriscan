import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { GoogleMark } from './GoogleMark'

it('renders a decorative 16px mark by default and accepts another size', () => {
  const view = render(<GoogleMark />)
  expect(screen.queryByRole('img')).not.toBeInTheDocument()
  const svg = view.container.firstElementChild
  expect(svg).toHaveAttribute('aria-hidden', 'true')
  expect(svg).toHaveAttribute('viewBox', '0 0 48 48')
  expect(svg).toHaveAttribute('width', '16')
  expect(svg).toHaveAttribute('height', '16')
  expect(svg?.children).toHaveLength(4)

  view.rerender(<GoogleMark size={20} />)
  expect(view.container.firstElementChild).toHaveAttribute('width', '20')
  expect(view.container.firstElementChild).toHaveAttribute('height', '20')
})
