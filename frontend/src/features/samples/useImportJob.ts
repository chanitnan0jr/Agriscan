import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getImportJob, importListKey, isRunning, jobPollMs, type ImportJobDetail } from './importApi'
import { invalidateSampleQueries } from './sampleWrite'

const quickPolls = 5
const quickPollMs = 500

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
      // No data: not loaded yet, or the client emptied it because asking again cannot change the answer.
      if (!state.data || !isRunning(state.data)) return false
      return state.dataUpdateCount < quickPolls ? quickPollMs : jobPollMs
    },
  })
}
