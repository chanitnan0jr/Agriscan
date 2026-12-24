import { useId } from 'react'
import { useLocale } from '../../shared/i18n/locale'
import { LanguageSwitch } from '../../shared/ui/LanguageSwitch'
import { accountCopy } from './accountCopy'

/** The shell owns the theme (one source of truth); pages receive it so the header toggle and this switch always agree. */
export type ThemeControl = { readonly dark: boolean; readonly toggle: () => void }

/** Language and theme, the same two controls the header has. */
export function Preferences({ theme }: { theme: ThemeControl }) {
  const { locale } = useLocale()
  const t = accountCopy[locale]
  const themeId = useId()
  return (
    <div className="account-prefs">
      <div className="account-pref-row">
        <span aria-hidden="true">{t.language}</span>
        <LanguageSwitch />
      </div>
      <div className="account-pref-row">
        <span id={themeId}>{t.theme}</span>
        <button type="button" role="switch" aria-checked={theme.dark} aria-labelledby={themeId} className="ws-control" onClick={theme.toggle}>
          {theme.dark ? t.themeOn : t.themeOff}
        </button>
      </div>
    </div>
  )
}
