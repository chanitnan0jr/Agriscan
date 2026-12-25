import { useEffect } from 'react'
import { useLocation } from 'react-router'

/**
 * Scrolls to and focuses the element the address names, also for a pasted link and for the same link pressed again.
 * A `<details>` target is opened and its summary takes focus.
 */
export function useHashTarget() {
  const { hash, key } = useLocation()
  useEffect(() => {
    const target = hash.length > 1 ? document.getElementById(hash.slice(1)) : null
    if (!target) return
    if (target instanceof HTMLDetailsElement) target.open = true
    target.scrollIntoView()
    const focusable = target instanceof HTMLDetailsElement ? target.querySelector('summary') : target
    focusable?.focus({ preventScroll: true })
    // After a hash typed into the address bar, the browser's own scroll to it moves focus to the page body.
    const again = setTimeout(() => {
      if (document.activeElement === document.body) focusable?.focus({ preventScroll: true })
    })
    return () => clearTimeout(again)
  }, [hash, key])
}
