import {
  Check,
  CircleAlert,
  CloudOff,
  GitMerge,
  HardDrive,
  RefreshCw,
  WifiOff,
  type LucideIcon,
} from 'lucide-react'
import { useState } from 'react'
import { useSync } from '@/app/sync/sync-context'
import { selectSyncStatus, type SyncStatus } from '@/app/sync/sync-store'
import { formatSyncTime } from '@/ui/lib/format-time'
import { en } from '@/i18n/en'
import { cn } from '@/ui/lib/utils'

const ICONS: Record<SyncStatus, LucideIcon> = {
  'local-only': CloudOff,
  'saved-locally': HardDrive,
  syncing: RefreshCw,
  synced: Check,
  offline: WifiOff,
  error: CircleAlert,
  conflict: GitMerge,
}

const TONES: Partial<Record<SyncStatus, string>> = {
  synced: 'text-(--success)',
  error: 'border-destructive/60 text-destructive',
  conflict: 'border-(--warning)/60 text-(--warning)',
}

/** Status chip in the top bar (`FR-SYNC-01`). */
export function SyncIndicator({ onClick }: { readonly onClick: () => void }) {
  const status = useSync(selectSyncStatus)
  const pending = useSync((s) => s.pending.length)
  const lastSyncedAt = useSync((s) => s.lastSyncedAt)
  const connected = status !== 'local-only'

  // One pulse when edits have arrived on GitHub, not after every look for changes there.
  const [unsent, setUnsent] = useState(false)
  const [pulse, setPulse] = useState(false)
  if (pending > 0 && !unsent) setUnsent(true)
  if (unsent && pending === 0 && status === 'synced') {
    setUnsent(false)
    setPulse(true)
  }
  if (pulse && status !== 'synced') setPulse(false)
  const Icon = ICONS[status]
  const label = en.sync.status[status]
  const details = connected
    ? [
        en.sync.hint[status],
        `${en.sync.lastSynced}: ${lastSyncedAt ? formatSyncTime(lastSyncedAt) : en.sync.never}`,
        en.sync.pendingCount(pending),
      ]
    : [en.sync.hint[status]]
  return (
    <button
      type="button"
      data-testid="sync-indicator"
      data-status={status}
      title={details.join('\n')}
      onClick={onClick}
      className={cn(
        'inline-flex h-7 items-center gap-1.5 rounded-sm border border-border bg-secondary px-2.5 text-xs font-medium text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
        TONES[status],
        pulse && 'sync-pulse motion-reduce:animate-none',
      )}
    >
      <Icon
        className={cn(
          'size-3.5',
          status === 'syncing' && 'animate-spin motion-reduce:animate-none',
        )}
        aria-hidden="true"
      />
      <span className="sr-only sm:not-sr-only">{label}</span>
      {connected && pending > 0 && status !== 'syncing' ? (
        <span className="tabular-nums">{pending}</span>
      ) : null}
    </button>
  )
}
