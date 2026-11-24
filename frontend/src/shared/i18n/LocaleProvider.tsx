import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { LocaleContext, type Locale } from './locale'

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<Locale>('en')

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  const value = useMemo(() => ({ locale, setLocale }), [locale])

  return (
    <LocaleContext value={value}>
      {children}
    </LocaleContext>
  )
}
