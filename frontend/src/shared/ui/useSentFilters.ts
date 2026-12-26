import { useState, useTransition } from 'react'
import { useLocation } from 'react-router'

const sameFilters = (a: URLSearchParams, b: URLSearchParams) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort())

/**
 * The filters a form shows, and `send` for a change of them. A change is on the page a moment after it was sent, on a slow device much later.
 * Until then the form shows and builds on what it sent, or a quick second change would undo the first.
 * `onOutside` runs after a navigation that was not the form's own (Back, a link), to replace text that was typed but not sent.
 */
export function useSentFilters(criteria: URLSearchParams, onOutside: (criteria: URLSearchParams) => void) {
  const { key } = useLocation()
  const [pending, startTransition] = useTransition()
  const [sent, setSent] = useState(criteria)
  const [seen, setSeen] = useState({ key, pending })
  // By navigation, not by value: a change and "Clear" right after it leave `criteria` as it was.
  if (seen.key !== key || seen.pending !== pending) {
    setSeen({ key, pending })
    const own = seen.pending && sameFilters(sent, criteria)
    if (!pending && !own) onOutside(criteria)
  }

  function send(next: URLSearchParams, navigate: () => void) {
    setSent(next)
    startTransition(navigate)
  }

  return [pending ? sent : criteria, send] as const
}
