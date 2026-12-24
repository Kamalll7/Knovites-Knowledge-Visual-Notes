import { useSync } from '@/app/sync/sync-context'
import { AUTO_SYNC_CHOICES } from '@/app/sync/sync-store'
import { en } from '@/i18n/en'

/** When changes are sent on their own (`FR-SYNC-04`), in the sync panel and in Settings. */
export function AutoSyncSelect() {
  const seconds = useSync((s) => s.autoSyncSeconds)
  const setSeconds = useSync((s) => s.setAutoSyncSeconds)
  return (
    <label className="flex items-center gap-2 text-xs text-muted-foreground">
      {en.sync.autoSync}
      <select
        value={seconds}
        onChange={(event) => void setSeconds(Number(event.target.value))}
        className="h-7 rounded-md border border-input bg-background px-1.5 text-xs text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        {AUTO_SYNC_CHOICES.map((choice) => (
          <option key={choice} value={choice}>
            {en.sync.autoSyncChoice[choice]}
          </option>
        ))}
      </select>
    </label>
  )
}
