import { QueryClient, type QueryClientConfig } from '@tanstack/react-query'

/**
 * Queries and mutations still run when the browser reports offline, so a lost network becomes an error.
 * `networkMode: 'always'` would otherwise turn `refetchOnReconnect` off, so lists would stay on the error after the network returns.
 */
export function createQueryClient(config: QueryClientConfig = {}): QueryClient {
  const defaults = config.defaultOptions
  return new QueryClient({
    ...config,
    defaultOptions: {
      ...defaults,
      queries: { refetchOnReconnect: true, ...defaults?.queries, networkMode: 'always' },
      mutations: { ...defaults?.mutations, networkMode: 'always' },
    },
  })
}
