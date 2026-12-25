import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { expect, it, vi } from 'vitest'
import { ModalDialog } from './ModalDialog'

function Host({ onClose, note, wide }: { onClose: () => void; note?: string; wide?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Open it</button>
      {open && (
        <ModalDialog title="Export samples" icon="M4 4h16" closeLabel="Close" {...(note ? { note } : {})} {...(wide ? { wide } : {})}
          onClose={() => { onClose(); setOpen(false) }}>
          <p>Content</p>
        </ModalDialog>
      )}
    </>
  )
}

async function open(props: { note?: string; wide?: boolean } = {}) {
  const onClose = vi.fn()
  const user = userEvent.setup()
  render(<Host onClose={onClose} {...props} />)
  await user.click(screen.getByRole('button', { name: 'Open it' }))
  return { onClose, user, dialog: screen.getByRole('dialog', { name: 'Export samples' }) }
}

it('starts on its title, describes itself by the note, and gives focus back after the close button', async () => {
  const { user, onClose, dialog } = await open({ note: 'Pick a format.' })
  expect(dialog).toHaveAttribute('open')
  expect(dialog).toHaveAccessibleDescription('Pick a format.')
  expect(dialog).toHaveClass('ws-modal', { exact: true })
  expect(dialog).toContainElement(screen.getByText('Content'))
  expect(screen.getByRole('heading', { name: 'Export samples', level: 2 })).toHaveFocus()
  await user.click(screen.getByRole('button', { name: 'Close' }))
  expect(onClose).toHaveBeenCalledOnce()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Open it' })).toHaveFocus()
})

it('closes on Escape, and has no description without a note', async () => {
  const { onClose, dialog } = await open({ wide: true })
  expect(dialog).not.toHaveAttribute('aria-describedby')
  expect(dialog).toHaveClass('ws-modal-wide')
  expect(fireEvent(dialog, new Event('cancel', { cancelable: true }))).toBe(false)
  expect(onClose).toHaveBeenCalledOnce()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})
