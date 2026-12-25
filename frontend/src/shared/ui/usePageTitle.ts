import { useEffect } from 'react'

/** The title in index.html, which Home and a page that is still loading keep. */
const SITE_TITLE = 'CoE-GFS | AgriScan Pro'

/** Names the browser tab after the page. Call it where the page's `h1` is rendered, with the same text. */
export function usePageTitle(title: string) {
  useEffect(() => {
    document.title = `${title} | AgriScan Pro`
    return () => { document.title = SITE_TITLE }
  }, [title])
}
