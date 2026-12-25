import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { expect, it, vi } from 'vitest'
import { useModalDialog } from './useModalDialog'

function Dialog({ onDismiss }: { onDismiss: () => void }) {
  const dialog = useModalDialog(onDismiss)
  return <dialog {...dialog} aria-label="box">content</dialog>
}

function Host({ onDismiss }: { onDismiss: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen((value) => !value)}>opener</button>
      {open && <Dialog onDismiss={onDismiss} />}
    </>
  )
}

async function open() {
  const onDismiss = vi.fn()
  const user = userEvent.setup()
  render(<Host onDismiss={onDismiss} />)
  await user.click(screen.getByRole('button', { name: 'opener' }))
  return { onDismiss, user, dialog: screen.getByRole('dialog', { name: 'box' }) }
}

it('opens on mount and gives focus back to the opener on unmount', async () => {
  const { user, onDismiss } = await open()
  const opener = screen.getByRole('button', { name: 'opener' })
  await user.click(opener)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(opener).toHaveFocus()
  expect(onDismiss).not.toHaveBeenCalled()
})

it('leaves closing to the owner, also when the browser closes it anyway', async () => {
  const { dialog, onDismiss } = await open()
  expect(fireEvent(dialog, new Event('cancel', { cancelable: true }))).toBe(false)
  expect(onDismiss).toHaveBeenCalledOnce()
  dialog.removeAttribute('open')
  fireEvent(dialog, new Event('close'))
  expect(dialog).toHaveAttribute('open')
  expect(onDismiss).toHaveBeenCalledTimes(2)
  fireEvent(dialog, new Event('close'))
  expect(onDismiss).toHaveBeenCalledTimes(2)
})
