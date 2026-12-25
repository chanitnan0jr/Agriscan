import type { ReactNode } from 'react'
import { appCopy, useLocale } from '../i18n/locale'
import { usePageTitle } from './usePageTitle'

/** Full-page notice for guests and accounts without the permission a page needs (title, optional action such as "Sign in"). */
export function GateMessage({ title, action }: { title: string; action?: ReactNode }) {
  usePageTitle(title)
  return (
    <section className="mx-auto max-w-[1440px] px-4 pt-28 pb-20 sm:px-10 lg:px-12">
      <div className="ws-state mx-auto max-w-xl">
        <span className="ws-state-icon">
          <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="11" width="18" height="11" rx="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </svg>
        </span>
        <h1 className="ws-state-title text-xl">{title}</h1>
        {action}
      </div>
    </section>
  )
}

/** Full-page spinner shown while the first session refresh is still running. */
export function GateLoading() {
  const { locale } = useLocale()
  return (
    <section className="mx-auto flex min-h-[60vh] max-w-[1440px] flex-col items-center justify-center gap-3 px-4 pt-24 pb-20 text-center">
      <svg viewBox="0 0 24 24" className="ws-spinner size-8 text-brand" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
        <path d="M21 12a9 9 0 1 1-6.2-8.56" />
      </svg>
      <output className="text-sm font-bold text-editorial">{appCopy[locale].loading}</output>
    </section>
  )
}
