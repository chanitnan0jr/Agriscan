/**
 * Two letters for an avatar: the first of the first two words, or the first two of a single word. Combining marks (Thai vowels and
 * tones, accents) are dropped first so a letter is never a lone mark, and letters are whole code points.
 */
export function initials(name: string): string {
  const [first = '', second] = name.replace(/\p{M}/gu, '').split(/\s+/).filter(Boolean)
  const letters = second === undefined ? Array.from(first).slice(0, 2) : [Array.from(first)[0], Array.from(second)[0]]
  return letters.join('').toUpperCase() || '?'
}
