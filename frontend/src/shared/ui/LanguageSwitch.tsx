import { appCopy, useLocale } from '../i18n/locale'

const LOCALE_OPTIONS = [
  { code: 'th', label: 'ภาษาไทย' },
  { code: 'en', label: 'English' },
] as const

export function LanguageSwitch() {
  const { locale, setLocale } = useLocale()

  return (
    <fieldset className="inline-flex h-8 items-center rounded-md border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-0.5 text-xs font-semibold">
      <legend className="sr-only">{appCopy[locale].language}</legend>
      {LOCALE_OPTIONS.map(({ code, label }) => (
        <button
          key={code}
          type="button"
          lang={code}
          aria-pressed={locale === code}
          aria-label={`${code.toUpperCase()} ${label}`}
          className="inline-flex h-full min-w-8 cursor-pointer items-center justify-center rounded-[4px] px-2 tracking-wide text-muted transition-colors hover:text-body aria-pressed:bg-surface aria-pressed:text-body aria-pressed:shadow-xs"
          onClick={() => setLocale(code)}
        >
          {code.toUpperCase()}
        </button>
      ))}
    </fieldset>
  )
}
