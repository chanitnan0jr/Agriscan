import { Component, type ReactNode } from 'react'
import { appCopy, useLocale } from '../shared/i18n/locale'
import { usePageTitle } from '../shared/ui/usePageTitle'

function PageErrorMessage({ showHomeLink }: { showHomeLink: boolean }) {
  const { locale } = useLocale()
  const t = appCopy[locale]
  usePageTitle(t.pageError)
  return (
    <section className="mx-auto max-w-6xl px-4 pt-24 pb-20">
      <section role="alert" className="ws-state mx-auto max-w-xl">
        <h1 className="ws-state-title text-2xl">{t.pageError}</h1>
        <button type="button" className="ws-control" onClick={() => { window.location.reload() }}>
          {t.pageRetry}
        </button>
        {showHomeLink && <a href="/" className="text-brand underline">{t.home}</a>}
      </section>
    </section>
  )
}

type PageBoundaryProps = {
  children: ReactNode
  /** Changes with the address: an error is cleared for the next page, which is not remounted by a key. */
  resetKey?: string
  /** Whether the message links home; off on Home and on the forced-password screen. */
  showHomeLink?: boolean
}

type PageBoundaryState = { failed: boolean; resetKey: string | undefined }

/** Keeps the shell around a page that throws or cannot load, replacing only the page with a message. */
export class PageBoundary extends Component<PageBoundaryProps, PageBoundaryState> {
  state: PageBoundaryState = { failed: false, resetKey: undefined }

  static getDerivedStateFromError(): Partial<PageBoundaryState> {
    return { failed: true }
  }

  static getDerivedStateFromProps(props: PageBoundaryProps, state: PageBoundaryState): Partial<PageBoundaryState> | null {
    if (state.resetKey === props.resetKey) return null
    return { failed: false, resetKey: props.resetKey }
  }

  render() {
    if (this.state.failed) return <PageErrorMessage showHomeLink={this.props.showHomeLink ?? true} />
    return this.props.children
  }
}
