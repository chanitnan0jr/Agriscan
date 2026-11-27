import { appCopy, useLocale, type Locale } from '../i18n/locale'

const LOCALE_OPTIONS = [
  { code: 'th', label: 'ภาษาไทย' },
  { code: 'en', label: 'English' },
] as const

function LocaleFlag({ code }: { code: Locale }) {
  if (code === 'th') {
    return (
      <svg viewBox="0 0 18 12" className="h-3 w-[18px] shrink-0 rounded-[2px] ring-1 ring-black/10" aria-hidden="true" data-flag="th">
        <rect width="18" height="12" fill="#A51931" />
        <rect y="2" width="18" height="8" fill="#F4F5F8" />
        <rect y="4" width="18" height="4" fill="#2D2A4A" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 18 12" className="h-3 w-[18px] shrink-0 rounded-[2px] ring-1 ring-black/10" aria-hidden="true" data-flag="en">
      <rect width="18" height="12" fill="#012169" />
      <path d="M0 0l18 12M18 0L0 12" stroke="#FFF" strokeWidth="2.4" />
      <path d="M0 0l18 12M18 0L0 12" stroke="#C8102E" strokeWidth="1" />
      <path d="M9 0v12M0 6h18" stroke="#FFF" strokeWidth="4" />
      <path d="M9 0v12M0 6h18" stroke="#C8102E" strokeWidth="2.2" />
    </svg>
  )
}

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
          className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-brand transition-colors aria-pressed:bg-brand aria-pressed:text-canvas"
          onClick={() => setLocale(code)}
        >
          <LocaleFlag code={code} />
          {code.toUpperCase()}
        </button>
      ))}
    </fieldset>
  )
}
