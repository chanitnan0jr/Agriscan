import { accountCopy } from '../features/account/accountCopy'
import { auditCopy } from '../features/audit/auditCopy'
import { dashboardCopy } from '../features/dashboard/copy'
import type { GuideLabels } from '../features/guide/guideContent'
import { sampleCopy } from '../features/samples/copy'
import { formCopy } from '../features/samples/formCopy'
import { importCopy, maxImportBytes } from '../features/samples/importCopy'
import { processCopy } from '../features/samples/processCopy'
import { usersCopy } from '../features/users/usersCopy'
import type { Locale } from '../shared/i18n/locale'

function labels(locale: Locale): GuideLabels {
  return {
    samples: sampleCopy[locale],
    form: formCopy[locale],
    imports: importCopy[locale],
    process: processCopy[locale],
    account: accountCopy[locale],
    users: usersCopy[locale],
    audit: auditCopy[locale],
    dashboard: dashboardCopy[locale],
    maxImportMiB: maxImportBytes / (1024 * 1024),
  }
}

/** Built once, so the guide's memo only runs again when the language changes. */
export const guideLabels: Readonly<Record<Locale, GuideLabels>> = { en: labels('en'), th: labels('th') }
