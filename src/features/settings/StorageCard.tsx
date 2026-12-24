import { useStorageUsage } from '@/app/useStorageUsage'
import { useWorkspaceStore } from '@/app/workspace-context'
import { SettingsCard } from '@/features/settings/SettingsCard'
import { en } from '@/i18n/en'
import { formatBytes } from '@/ui/lib/format-bytes'

/** Space the notes take in this browser (`FR-SET-02`). */
export function StorageCard() {
  const usage = useStorageUsage()
  const notes = useWorkspaceStore((s) => Object.keys(s.tree.nodes).length)
  const share = usage?.quotaBytes ? usage.usedBytes / usage.quotaBytes : null

  return (
    <SettingsCard
      data-testid="storage-card"
      title={en.settings.storageTitle}
      description={en.settings.storageNotes(notes)}
    >
      {usage ? (
        <div className="mt-3 space-y-2 text-sm">
          <p>
            {usage.quotaBytes
              ? en.settings.storageUsed(formatBytes(usage.usedBytes), formatBytes(usage.quotaBytes))
              : formatBytes(usage.usedBytes)}
          </p>
          {share !== null ? (
            <div
              aria-hidden="true"
              className="h-1.5 max-w-sm overflow-hidden rounded-full bg-muted"
            >
              <div
                className="h-full min-w-1 rounded-full bg-primary"
                style={{ width: `${Math.min(share * 100, 100)}%` }}
              />
            </div>
          ) : null}
          <p className="text-xs text-muted-foreground">
            {usage.persistent ? en.settings.storagePersistent : en.settings.storageTemporary}
          </p>
        </div>
      ) : usage === null ? (
        <p className="mt-3 text-sm text-muted-foreground">{en.settings.storageUnknown}</p>
      ) : null}
    </SettingsCard>
  )
}
