import type { SyncState } from '@/app/sync/sync-store'
import { en } from '@/i18n/en'
import { formatSyncTime } from '@/ui/lib/format-time'
import { cn } from '@/ui/lib/utils'

export type LogEntry = Awaited<ReturnType<SyncState['loadLog']>>[number]

function describeLogEntry(entry: LogEntry): string {
  return [en.log.code[entry.code], entry.message].filter(Boolean).join(': ') || entry.code
}

/** Entries of the local log, newest first (`FR-SYNC-01`, `FR-SET-04`). */
export function LogList({ entries }: { readonly entries: readonly LogEntry[] }) {
  if (entries.length === 0) {
    return <p className="mt-1 text-xs text-muted-foreground">{en.log.empty}</p>
  }
  return (
    <ul
      tabIndex={0}
      aria-label={en.log.title}
      className="mt-1 max-h-48 space-y-1 overflow-y-auto rounded-sm text-xs text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {entries.map((entry) => (
        <li key={entry.id} className="flex gap-2">
          <time className="shrink-0 tabular-nums" dateTime={entry.timestamp}>
            {formatSyncTime(entry.timestamp)}
          </time>
          <span
            className={cn('min-w-0 break-words', entry.level === 'error' && 'text-destructive')}
          >
            {entry.level === 'info' ? null : `${en.log.level[entry.level]} · `}
            {describeLogEntry(entry)}
          </span>
        </li>
      ))}
    </ul>
  )
}
