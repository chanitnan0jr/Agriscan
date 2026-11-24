import { useCallback, useEffect, useState } from 'react'

const STORAGE_KEY = 'agriscan-theme'

function readInitialDark(): boolean {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY)
    if (saved === 'dark') return true
    if (saved === 'light') return false
  } catch {
    // Storage may be unavailable in restricted contexts.
  }
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches
}

export function useTheme(): { readonly dark: boolean; readonly toggle: () => void } {
  const [dark, setDark] = useState<boolean>(readInitialDark)

  useEffect(() => {
    document.documentElement.classList.toggle('app-dark', dark)
    return () => {
      document.documentElement.classList.remove('app-dark')
    }
  }, [dark])

  const toggle = useCallback(() => {
    setDark((prev) => {
      const next = !prev
      try {
        window.localStorage.setItem(STORAGE_KEY, next ? 'dark' : 'light')
      } catch {
        // Ignore storage write errors in restricted contexts.
      }
      return next
    })
  }, [])

  return { dark, toggle }
}

