import { QueryCache, QueryClient, type Query, type QueryClientConfig } from '@tanstack/react-query'
import { classifyFailure, isAccessRejected } from './client'

/** What is gone must not come back with the next failure, as a placeholder or out of the cache. Other failures keep what was loaded. */
function forgetWhatIsGone(error: unknown, query: Query<unknown, unknown, unknown>, cache: QueryCache) {
  const rejected = isAccessRejected(error)
  if (rejected || classifyFailure(error).kind === 'missing') query.setState({ data: undefined, dataUpdatedAt: 0 })
  // Queries on screen get an answer of their own; a reset one among them would wait for nothing.
  if (rejected) for (const hidden of cache.findAll({ type: 'inactive' })) hidden.reset()
}

/**
 * Queries and mutations still run when the browser reports offline, so a lost network becomes an error.
 * `networkMode: 'always'` would otherwise turn `refetchOnReconnect` off, so lists would stay on the error after the network returns.
 */
export function createQueryClient(config: QueryClientConfig = {}): QueryClient {
  const defaults = config.defaultOptions
  const queryCache: QueryCache = new QueryCache({ onError: (error, query) => forgetWhatIsGone(error, query, queryCache) })
  return new QueryClient({
    ...config,
    queryCache,
    defaultOptions: {
      ...defaults,
      queries: { refetchOnReconnect: true, ...defaults?.queries, networkMode: 'always' },
      mutations: { ...defaults?.mutations, networkMode: 'always' },
    },
  })
}
