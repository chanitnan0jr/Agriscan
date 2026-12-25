import { expect, it, vi } from 'vitest'
import { z } from './zod'

it('turns off compiled parsers so zod never evaluates a string', () => {
  const evaluate = vi.fn()
  vi.stubGlobal('Function', evaluate)
  const parsed = z.object({ name: z.string() }).parse({ name: 'a' })
  vi.unstubAllGlobals()
  expect(z.config().jitless).toBe(true)
  expect(evaluate).not.toHaveBeenCalled()
  expect(parsed).toEqual({ name: 'a' })
})
