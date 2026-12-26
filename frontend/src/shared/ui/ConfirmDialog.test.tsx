import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { ConfirmDialog } from './ConfirmDialog'

function renderDialog(props: Partial<Parameters<typeof ConfirmDialog>[0]> = {}) {
  const onConfirm = vi.fn()
  const onCancel = vi.fn()
  const view = render(
    <ConfirmDialog open title="Delete this sample?" description="Sample A-1 will be removed." confirmLabel="Delete" cancelLabel="Cancel"
      onConfirm={onConfirm} onCancel={onCancel} {...props} />,
  )
  return { onConfirm, onCancel, ...view }
}

it('stays closed until opened, then exposes a labelled, described modal that starts on Cancel', () => {
  const { rerender } = renderDialog({ open: false })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  rerender(<ConfirmDialog open title="Delete this sample?" description="Sample A-1 will be removed." confirmLabel="Delete" cancelLabel="Cancel" onConfirm={vi.fn()} onCancel={vi.fn()} />)
  const dialog = screen.getByRole('dialog', { name: 'Delete this sample?' })
  expect(dialog).toHaveAccessibleDescription('Sample A-1 will be removed.')
  expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()
  rerender(<ConfirmDialog open={false} title="Delete this sample?" description="x" confirmLabel="Delete" cancelLabel="Cancel" onConfirm={vi.fn()} onCancel={vi.fn()} />)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('confirms and cancels through its buttons', async () => {
  const { onConfirm, onCancel } = renderDialog({ open: true })
  await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
  expect(onConfirm).toHaveBeenCalledOnce()
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(onCancel).toHaveBeenCalledOnce()
})

it('asks the owner to close on Escape instead of closing itself, unless a request is pending', () => {
  const { onCancel, rerender } = renderDialog({ open: true })
  const dialog = screen.getByRole('dialog')
  expect(fireEvent(dialog, new Event('cancel', { cancelable: true }))).toBe(false)
  expect(onCancel).toHaveBeenCalledOnce()
  expect(dialog).toHaveAttribute('open')
  rerender(<ConfirmDialog open pending title="t" description="d" confirmLabel="Delete" cancelLabel="Cancel" onConfirm={vi.fn()} onCancel={onCancel} />)
  fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))
  expect(onCancel).toHaveBeenCalledOnce()
})

it('disables both buttons while pending and announces errors', () => {
  renderDialog({ open: true, pending: true, error: 'Could not delete.' })
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Delete' })).toHaveAttribute('aria-busy', 'true')
  expect(screen.getByRole('alert')).toHaveTextContent('Could not delete.')
})

it('styles the confirm button as destructive by default and as primary for a routine confirmation', () => {
  const { rerender } = renderDialog({ open: true })
  expect(screen.getByRole('button', { name: 'Delete' })).toHaveClass('ws-danger')
  rerender(<ConfirmDialog open tone="primary" title="Approve?" description="x" confirmLabel="Approve" cancelLabel="Cancel" onConfirm={vi.fn()} onCancel={vi.fn()} />)
  expect(screen.getByRole('button', { name: 'Approve' })).toHaveClass('ws-primary')
  expect(screen.getByRole('button', { name: 'Approve' })).not.toHaveClass('ws-danger')
})

it('puts the focus back on Cancel when a pending attempt fails', () => {
  const props = { title: 't', description: 'd', confirmLabel: 'Delete', cancelLabel: 'Cancel', onConfirm: vi.fn(), onCancel: vi.fn() }
  const { rerender } = render(<ConfirmDialog open {...props} />)
  screen.getByRole('button', { name: 'Delete' }).focus()
  rerender(<ConfirmDialog open pending {...props} />)
  expect(screen.getByRole('button', { name: 'Cancel' })).not.toHaveFocus()
  rerender(<ConfirmDialog open error="Could not delete." {...props} />)
  expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()
})

function browserCloses(dialog: HTMLElement) {
  dialog.removeAttribute('open')
  fireEvent(dialog, new Event('close'))
}

it('comes back and asks the owner to cancel when the browser closes it anyway', () => {
  const { onCancel, rerender } = renderDialog({ open: true })
  const dialog = screen.getByRole('dialog')
  browserCloses(dialog)
  expect(dialog).toHaveAttribute('open')
  expect(onCancel).toHaveBeenCalledOnce()
  rerender(<ConfirmDialog open pending title="t" description="d" confirmLabel="Delete" cancelLabel="Cancel" onConfirm={vi.fn()} onCancel={onCancel} />)
  browserCloses(dialog)
  expect(dialog).toHaveAttribute('open')
  expect(onCancel).toHaveBeenCalledOnce()
  // A stale close event for a dialog that is open again changes nothing.
  fireEvent(dialog, new Event('close'))
  expect(onCancel).toHaveBeenCalledOnce()
})

it('renders extra content between the description and the error without putting it in the accessible description', () => {
  renderDialog({
    open: true,
    description: 'Delete 2 samples and their results.',
    error: 'Could not delete.',
    children: (
      <ul aria-label="Chosen IDs">
        <li>ID-ONE-LONG</li>
        <li>ID-TWO-LONG</li>
      </ul>
    ),
  })
  const dialog = screen.getByRole('dialog', { name: 'Delete this sample?' })
  expect(dialog).toHaveAccessibleDescription('Delete 2 samples and their results.')
  const description = screen.getByText('Delete 2 samples and their results.')
  const list = screen.getByRole('list', { name: 'Chosen IDs' })
  const alert = screen.getByRole('alert')
  expect(description.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0)
  expect(list.compareDocumentPosition(alert) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0)
  expect(list.parentElement).toBe(dialog)
})
