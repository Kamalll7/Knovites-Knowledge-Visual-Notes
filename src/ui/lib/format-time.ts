const SAME_DAY = new Intl.DateTimeFormat('en', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})
const OTHER_DAY = new Intl.DateTimeFormat('en', {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

/** Short local time, with the date when it was not today. */
export function formatSyncTime(value: string | number, now: Date = new Date()): string {
  const date = new Date(value)
  return (date.toDateString() === now.toDateString() ? SAME_DAY : OTHER_DAY).format(date)
}
