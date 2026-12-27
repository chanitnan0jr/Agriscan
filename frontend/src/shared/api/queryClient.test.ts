import { expect, it } from 'vitest'
import { createQueryClient } from './queryClient'

it('runs queries and mutations while the browser is offline and keeps the caller defaults', () => {
  const bare = createQueryClient()
  expect(bare.getDefaultOptions().queries?.networkMode).toBe('always')
  expect(bare.getDefaultOptions().queries?.refetchOnReconnect).toBe(true)
  expect(bare.getDefaultOptions().mutations?.networkMode).toBe('always')

  const custom = createQueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: 30_000, networkMode: 'online', refetchOnReconnect: false },
      mutations: { retry: false, networkMode: 'online' },
    },
  })
  expect(custom.getDefaultOptions().queries).toMatchObject({
    retry: false, staleTime: 30_000, networkMode: 'always', refetchOnReconnect: false,
  })
  expect(custom.getDefaultOptions().mutations).toMatchObject({ retry: false, networkMode: 'always' })
})
