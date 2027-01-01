import { expect, it } from 'vitest'
import { initials } from './initials'

it.each([
  ['Dev Researcher A', 'DR'],
  ['  ada   lovelace ', 'AL'],
  ['admin', 'AD'],
  ['x', 'X'],
  ['สมชาย ใจดี', 'สใ'],
  ['กิตติ', 'กต'],
  ['เอก', 'เอ'],
  ['ก้อง วิชัย', 'กว'],
  ['\u{20BB7}野家', '\u{20BB7}野'],
  ['\u{20BB7} Bee', '\u{20BB7}B'],
  ['', '?'],
  ['   ', '?'],
])('takes %j to %s', (name, expected) => {
  expect(initials(name)).toBe(expected)
})
