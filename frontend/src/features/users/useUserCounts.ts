import { useQuery } from '@tanstack/react-query'
import { listUsers } from './usersApi'

export type UserCounts = { readonly total: number; readonly active: number; readonly inactive: number; readonly administrators: number }

/** The API has no summary: each count is the `total` of a one-row list request. */
async function countUsers(token: string, signal: AbortSignal): Promise<UserCounts> {
  const count = async (filter: string) => (await listUsers(filter + '&page_size=1', token, signal)).total
  const [active, inactive, administrators] = await Promise.all([count('status=active'), count('status=inactive'), count('role=administrator')])
  return { total: active + inactive, active, inactive, administrators }
}

/** Counts of the whole directory, whatever the list is filtered to. The key starts with 'users', so a change refreshes them too. */
export function useUserCounts(token: string) {
  const result = useQuery({ queryKey: ['users', 'counts'], queryFn: ({ signal }) => countUsers(token, signal) })
  // After a failed refresh the earlier numbers are out of date: show none. The list reports what is wrong.
  const counts = result.isError ? null : result.data ?? null
  return { counts, loading: result.isPending }
}
