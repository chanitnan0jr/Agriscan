import { useQuery, useQueryClient } from '@tanstack/react-query'
import { classifyFailure } from '../../shared/api/client'
import { getImportJob, importListKey, isRunning, jobPollMs, type ImportJobDetail } from './importApi'
import { invalidateSampleQueries } from './sampleWrite'

const quickPolls = 5
const quickPollMs = 500
/** Asking again cannot change these answers. */
const finalFailures: ReadonlySet<string> = new Set(['expired', 'denied', 'missing'])

/**
 * One import job, asked about until it ends: quickly at first, because a small file is saved within a second. The answer that
 * first shows it ended refreshes the samples and the history, once however many components watch the job.
 */
export function useImportJob(id: number, token: string) {
  const client = useQueryClient()
  const queryKey = ['import-jobs', 'one', id]
  return useQuery({
    queryKey,
    queryFn: async ({ signal }) => {
      const before = client.getQueryData<ImportJobDetail>(queryKey)
      const job = await getImportJob(id, token, signal)
      if (!isRunning(job) && (!before || isRunning(before))) {
        invalidateSampleQueries(client, 'active')
        void client.invalidateQueries({ queryKey: importListKey })
      }
      return job
    },
    refetchInterval: ({ state }) => {
      if (!state.data || !isRunning(state.data) || finalFailures.has(classifyFailure(state.error).kind)) return false
      return state.dataUpdateCount < quickPolls ? quickPollMs : jobPollMs
    },
  })
}
