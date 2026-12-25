import { expect, it } from 'vitest'
import { apiCopy } from './apiCopy'

it('keeps the same placeholders in both languages', () => {
  const holes = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort()
  for (const [key, english] of Object.entries(apiCopy.en)) {
    const thai = apiCopy.th[key as keyof typeof apiCopy.en]
    expect(thai).not.toBe(english)
    expect(holes(thai)).toEqual(holes(english))
  }
})
