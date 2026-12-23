import { useSync } from '@/app/sync/sync-context'
import { en } from '@/i18n/en'
import { Button } from '@/ui/components/button'

/** Download progress of the first import, with a way to stop it (`FR-ONB-08`). */
export function SyncProgress() {
  const importing = useSync((s) => s.importing && s.running !== null)
  const progress = useSync((s) => s.progress)
  const cancel = useSync((s) => s.cancel)
  if (!importing) return null
  return (
    <div className="space-y-2" data-testid="import-progress">
      <div className="flex items-center justify-between gap-3 text-xs">
        <span>{en.sync.importing}</span>
        <span className="text-muted-foreground tabular-nums">
          {progress ? en.sync.progress(progress.done, progress.total) : null}
        </span>
      </div>
      <div className="flex items-center gap-3">
        <progress
          aria-label={en.sync.importing}
          className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted accent-(--accent) [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary"
          max={progress?.total ?? 1}
          {...(progress ? { value: progress.done } : {})}
        />
        <Button size="xs" variant="outline" onClick={cancel}>
          {en.sync.stop}
        </Button>
      </div>
    </div>
  )
}
