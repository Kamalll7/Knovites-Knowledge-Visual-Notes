import { useEffect, useState } from 'react'
import { useSync } from '@/app/sync/sync-context'
import { AUTO_SYNC_CHOICES, selectSyncStatus } from '@/app/sync/sync-store'
import { useWorkspaceStore } from '@/app/workspace-context'
import { formatSyncTime } from '@/features/sync-status/format'
import { SyncProgress } from '@/features/sync-status/SyncProgress'
import { en } from '@/i18n/en'
import { Button } from '@/ui/components/button'
import { cn } from '@/ui/lib/utils'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/ui/components/dialog'

type LogEntry = Awaited<ReturnType<ReturnType<typeof useLoadLog>>>[number]
const useLoadLog = () => useSync((s) => s.loadLog)

export interface SyncPanelProps {
  readonly onClose: () => void
  readonly onReviewConflicts: () => void
  readonly onChangeToken: () => void
}

/** Pending files, log, errors, and manual actions (`FR-SYNC-01`). */
export function SyncPanel({ onClose, onReviewConflicts, onChangeToken }: SyncPanelProps) {
  const state = useSync((s) => s)
  const loadLog = useLoadLog()
  const readOnly = useWorkspaceStore((s) => s.isReadOnlyTab || s.storageError !== null)
  const status = selectSyncStatus(state)
  const { connection, pending, problem, conflicts, notices, running, paused, importing } = state
  const [log, setLog] = useState<readonly LogEntry[]>([])

  useEffect(() => {
    let cancelled = false
    void loadLog().then((entries) => {
      if (!cancelled) setLog(entries)
    })
    return () => {
      cancelled = true
    }
  }, [loadLog, running, problem])

  if (!connection) return null
  const busy = readOnly || running !== null || !state.online || conflicts.length > 0
  const needsToken = problem?.kind === 'auth' || problem?.kind === 'forbidden'

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent
        data-testid="sync-panel"
        className="flex max-h-[86vh] w-[min(94vw,34rem)] flex-col gap-4"
      >
        <DialogHeader>
          <DialogTitle>{en.sync.panelTitle}</DialogTitle>
          <DialogDescription>
            {connection.owner}/{connection.repo} ({connection.branch})
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-1 text-sm" aria-live="polite">
          <p className="font-medium" data-testid="sync-panel-status">
            {en.sync.status[status]}
          </p>
          <p className="text-xs text-muted-foreground">
            {paused && importing ? en.sync.importPaused : en.sync.hint[status]} {en.sync.lastSynced}
            : {state.lastSyncedAt ? formatSyncTime(state.lastSyncedAt) : en.sync.never}.
          </p>
        </div>

        {problem ? (
          <div
            role="alert"
            className="space-y-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm"
          >
            <p>{en.sync.problem[problem.kind]}</p>
            {problem.retryAt !== null ? (
              <p className="text-xs text-muted-foreground">
                {en.sync.retryAt} {formatSyncTime(problem.retryAt)}.
              </p>
            ) : null}
            {needsToken ? (
              <Button size="sm" variant="outline" onClick={onChangeToken}>
                {en.sync.changeToken}
              </Button>
            ) : null}
          </div>
        ) : null}

        <SyncProgress />

        <div className="flex flex-wrap items-center gap-2">
          {conflicts.length > 0 ? (
            <Button size="sm" onClick={onReviewConflicts}>
              {en.sync.reviewConflicts(conflicts.length)}
            </Button>
          ) : null}
          <Button
            size="sm"
            variant={conflicts.length > 0 ? 'outline' : 'default'}
            disabled={busy}
            onClick={() => void state.syncNow()}
          >
            {paused && importing ? en.sync.resume : en.sync.syncNow}
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void state.pullOnly()}>
            {en.sync.pullOnly}
          </Button>
          <label className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
            {en.sync.autoSync}
            <select
              value={state.autoSyncSeconds}
              onChange={(event) => void state.setAutoSyncSeconds(Number(event.target.value))}
              className="h-7 rounded-md border border-input bg-background px-1.5 text-xs text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              {AUTO_SYNC_CHOICES.map((seconds) => (
                <option key={seconds} value={seconds}>
                  {en.sync.autoSyncChoice[seconds]}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="min-h-0 space-y-4 overflow-y-auto">
          {notices.length > 0 ? (
            <ul className="space-y-1.5 text-xs">
              {notices.map((notice) => (
                <li key={notice.path} className="rounded-md border border-(--warning)/40 p-2">
                  <span className="font-mono break-all">{notice.path}</span>
                  <p className="text-(--warning)">{en.sync.notice[notice.reason]}</p>
                </li>
              ))}
            </ul>
          ) : null}

          <section>
            <h3 className="text-xs font-medium">
              {en.sync.pendingTitle} ({pending.length})
            </h3>
            {pending.length === 0 ? (
              <p className="mt-1 text-xs text-muted-foreground">{en.sync.nothingPending}</p>
            ) : (
              <ul
                data-testid="sync-pending-files"
                className="mt-1 max-h-40 space-y-0.5 overflow-y-auto font-mono text-xs text-muted-foreground"
              >
                {pending.map((file) => (
                  <li key={`${file.change}:${file.path}`} className="break-all">
                    {file.path}
                    {file.change === 'delete' ? (
                      <span className="text-destructive"> ({en.sync.deleted})</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <h3 className="text-xs font-medium">{en.sync.logTitle}</h3>
            {log.length === 0 ? (
              <p className="mt-1 text-xs text-muted-foreground">{en.sync.logEmpty}</p>
            ) : (
              <ul className="mt-1 max-h-48 space-y-1 overflow-y-auto text-xs text-muted-foreground">
                {log.map((entry) => (
                  <li key={entry.id} className="flex gap-2">
                    <time className="shrink-0 tabular-nums" dateTime={entry.timestamp}>
                      {formatSyncTime(entry.timestamp)}
                    </time>
                    <span
                      className={cn(
                        'min-w-0 break-words',
                        entry.level === 'error' && 'text-destructive',
                      )}
                    >
                      {[en.sync.logCode[entry.code], entry.message].filter(Boolean).join(': ')}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  )
}
