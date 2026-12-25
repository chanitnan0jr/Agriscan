import { useCallback, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { isLocale, LocaleContext, type Locale } from './locale'

const STORAGE_KEY = 'agriscan-locale'

function readInitialLocale(): Locale {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY)
    if (isLocale(saved)) return saved
  } catch {
    // Storage may be unavailable in restricted contexts.
  }
  return 'en'
}

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(readInitialLocale)

  // Layout effect: <html lang> is right before the first paint, so Thai text never renders under lang="en".
  useLayoutEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next)
    try {
      window.localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // Ignore storage write errors in restricted contexts.
    }
  }, [])

  const value = useMemo(() => ({ locale, setLocale }), [locale, setLocale])

  return (
    <LocaleContext value={value}>
      {children}
    </LocaleContext>
  )
}
