import { GitBranch } from 'lucide-react'
import { useState } from 'react'
import { useSync } from '@/app/sync/sync-context'
import { useSyncUi } from '@/app/sync/sync-ui-context'
import { useWorkspaceStore } from '@/app/workspace-context'
import { DisconnectDialog } from '@/features/settings/DisconnectDialog'
import { en } from '@/i18n/en'
import { Button } from '@/ui/components/button'

/** Repository connection in Settings (`FR-ONB-02`, `FR-ONB-06`). */
export function ConnectionCard() {
  const connection = useSync((s) => s.connection)
  const demo = useSync((s) => s.demo)
  const ready = useSync((s) => s.ready)
  const readOnly = useWorkspaceStore((s) => s.isReadOnlyTab || s.storageError !== null)
  const { openConnect, openPanel } = useSyncUi()
  const [disconnecting, setDisconnecting] = useState(false)

  return (
    <div
      data-testid="connection-card"
      className="rounded-lg border border-border bg-card p-5 shadow-sm"
    >
      <div className="flex items-start gap-3">
        <GitBranch className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
        <div className="min-w-0 space-y-3">
          <div>
            <h2 className="text-base font-medium text-foreground">{en.settings.connectionTitle}</h2>
            <p className="mt-1 text-sm break-words text-muted-foreground">
              {connection
                ? `${en.settings.connectedTo} ${connection.owner}/${connection.repo}, ${en.settings.branch} ${connection.branch}.`
                : en.settings.connectionBody}{' '}
              {demo ? en.settings.demoActive : null}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {connection ? (
              <>
                <Button size="sm" variant="outline" onClick={openPanel}>
                  {en.settings.openSync}
                </Button>
                <Button size="sm" variant="outline" disabled={readOnly} onClick={openConnect}>
                  {en.settings.replaceToken}
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={readOnly}
                  onClick={() => setDisconnecting(true)}
                >
                  {en.settings.disconnect}
                </Button>
              </>
            ) : (
              <Button size="sm" disabled={!ready || readOnly} onClick={openConnect}>
                {en.connect.title}
              </Button>
            )}
          </div>
        </div>
      </div>
      {disconnecting ? <DisconnectDialog onClose={() => setDisconnecting(false)} /> : null}
    </div>
  )
}
