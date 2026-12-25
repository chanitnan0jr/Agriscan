import { useEffect, useRef, type SyntheticEvent } from 'react'

/**
 * A dialog that is mounted only while open: it takes focus on mount and gives it back to the opener on unmount. `onDismiss` hears
 * every Escape and decides; the dialog stays up until its owner unmounts it.
 */
export function useModalDialog(onDismiss: () => void) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const opener = document.activeElement
    const node = ref.current
    node?.showModal()
    return () => {
      node?.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [])

  return {
    ref,
    onCancel: (event: SyntheticEvent) => {
      event.preventDefault()
      onDismiss()
    },
    // Browsers may close on a repeated Escape although cancel was prevented: put the dialog back, then treat it as that Escape.
    onClose: (event: SyntheticEvent<HTMLDialogElement>) => {
      if (event.currentTarget.open) return
      event.currentTarget.showModal()
      onDismiss()
    },
  }
}
