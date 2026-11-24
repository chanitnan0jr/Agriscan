import { appCopy, useLocale } from '../i18n/locale'

const LOCALE_OPTIONS = [
  { code: 'th', label: 'ภาษาไทย' },
  { code: 'en', label: 'English' },
] as const

export function LanguageSwitch() {
  const { locale, setLocale } = useLocale()

  return (
    <fieldset className="inline-flex rounded-full border border-brand/20 bg-canvas p-0.5 text-xs font-bold">
      <legend className="sr-only">{appCopy[locale].language}</legend>
      {LOCALE_OPTIONS.map(({ code, label }) => (
        <button
          key={code}
          type="button"
          lang={code}
          aria-pressed={locale === code}
          aria-label={label}
          className="min-h-8 cursor-pointer rounded-full px-2 text-brand aria-pressed:bg-brand aria-pressed:text-canvas"
          onClick={() => setLocale(code)}
        >
          {code.toUpperCase()}
        </button>
      ))}
    </fieldset>
  )
}
