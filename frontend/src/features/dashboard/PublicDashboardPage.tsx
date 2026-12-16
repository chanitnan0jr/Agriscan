import { appCopy, useLocale } from '../../shared/i18n/locale'
import { PageHeading } from '../../shared/ui/PageHeading'

// Draft slot: replaced by the Public Dashboard page in the frontend migration (doc/plans/2026-12-16-frontend-design-system-and-drafts.md).
export default function PublicDashboardPage() {
  const { locale } = useLocale()
  return (
    <section className="ws-page">
      <PageHeading title={appCopy[locale].dashboard} description="Draft slot — Public Dashboard" />
    </section>
  )
}
