import { appCopy, useLocale } from '../i18n/locale'

export function LanguageSwitch() {
  const { locale, setLocale } = useLocale()

  return (
    <div role="group" aria-label={appCopy[locale].language} className="inline-flex rounded-full border border-brand/20 bg-canvas p-0.5 text-xs font-bold">
      {(['th', 'en'] as const).map((option) => (
        <button
          key={option}
          type="button"
          lang={option}
          aria-pressed={locale === option}
          aria-label={option === 'th' ? 'ภาษาไทย' : 'English'}
          className="min-h-8 cursor-pointer rounded-full px-2 text-brand aria-pressed:bg-brand aria-pressed:text-canvas"
          onClick={() => setLocale(option)}
        >
          {option.toUpperCase()}
        </button>
      ))}
    </div>
  )
}
