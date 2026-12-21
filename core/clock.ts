/** Days and times as they are at the resort, wherever the phone happens to be. Zones are IANA names, such as Europe/Paris. */

const parts = (zone: string, time: number) => {
  const found = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(time)
      .map(({ type, value }) => [type, value]),
  )
  return { year: +found.year!, month: +found.month!, day: +found.day!, hour: +found.hour!, minute: +found.minute!, second: +found.second! }
}

/** How far the zone's clocks are ahead of UTC at this moment. Milliseconds. */
const ahead = (zone: string, time: number) => {
  const { year, month, day, hour, minute, second } = parts(zone, time)
  return Date.UTC(year, month - 1, day, hour, minute, second) - Math.floor(time / 1000) * 1000
}

/** Midnight at the start of the resort's day. */
export function startOfDay(zone: string, time: number): number {
  const { year, month, day } = parts(zone, time)
  const midnight = Date.UTC(year, month - 1, day)
  // Checked twice, for the nights the clocks change.
  const guess = midnight - ahead(zone, midnight)
  return midnight - ahead(zone, guess)
}

/** The resort's date, as YYYY-MM-DD. */
export function dateIn(zone: string, time: number): string {
  const { year, month, day } = parts(zone, time)
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** Minutes since midnight at the resort. */
export function minuteOfDay(zone: string, time: number): number {
  const { hour, minute } = parts(zone, time)
  return hour * 60 + minute
}

/** The time on the resort's clocks, such as 14:05. */
export function clockIn(zone: string, time: number): string {
  const { hour, minute } = parts(zone, time)
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}
