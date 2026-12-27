const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/
const dayFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', day: '2-digit', month: '2-digit', year: 'numeric' })
const dateTimeFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Bangkok', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

/** True only for a real Gregorian calendar date formatted as `YYYY-MM-DD`. */
export function isIsoDate(value: string): boolean {
  if (!DATE_ONLY.test(value) || value.startsWith('0000-')) return false
  const time = Date.parse(`${value}T00:00:00Z`)
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value
}

/** `dd/mm/yyyy` (Gregorian, same in TH and EN). Date-only values are rearranged as-is; timestamps use Asia/Bangkok. */
export function formatDate(value: string) {
  const match = DATE_ONLY.exec(value)
  if (match) return `${match[3]}/${match[2]}/${match[1]}`
  const time = Date.parse(value)
  return Number.isNaN(time) ? value : dayFormat.format(time)
}

/** `dd/mm/yyyy HH:mm` (24h, Asia/Bangkok). */
export function formatDateTime(value: string) {
  const time = Date.parse(value)
  return Number.isNaN(time) ? value : dateTimeFormat.format(time).replace(',', '')
}
