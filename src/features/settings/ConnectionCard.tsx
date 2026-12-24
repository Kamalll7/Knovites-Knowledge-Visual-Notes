import { useState } from 'react'
import { AutoSyncSelect } from '@/app/sync/AutoSyncSelect'
import { useSync } from '@/app/sync/sync-context'
import { useSyncUi } from '@/app/sync/sync-ui-context'
import { useWorkspaceStore } from '@/app/workspace-context'
import { DisconnectDialog } from '@/features/settings/DisconnectDialog'
import { SettingsCard } from '@/features/settings/SettingsCard'
import { en } from '@/i18n/en'
import { Button } from '@/ui/components/button'

/** Repository connection and automatic sync in Settings (`FR-ONB-02`, `FR-ONB-06`, `FR-SET-02`). */
export function ConnectionCard() {
  const connection = useSync((s) => s.connection)
  const demo = useSync((s) => s.demo)
  const ready = useSync((s) => s.ready)
  const readOnly = useWorkspaceStore((s) => s.isReadOnlyTab || s.storageError !== null)
  const { openConnect, openPanel } = useSyncUi()
  const [disconnecting, setDisconnecting] = useState(false)

  return (
    <SettingsCard
      data-testid="connection-card"
      title={en.settings.connectionTitle}
      description={
        <>
          {connection
            ? `${en.settings.connectedTo} ${connection.owner}/${connection.repo}, ${en.settings.branch} ${connection.branch}.`
            : en.settings.connectionBody}{' '}
          {demo ? en.settings.demoActive : null}
        </>
      }
    >
      {connection ? (
        <>
          <div className="mt-4 flex flex-wrap gap-2">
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
          </div>
          <div className="mt-4">
            <AutoSyncSelect />
          </div>
        </>
      ) : (
        <Button size="sm" className="mt-4" disabled={!ready || readOnly} onClick={openConnect}>
          {en.connect.title}
        </Button>
      )}
      {disconnecting ? <DisconnectDialog onClose={() => setDisconnecting(false)} /> : null}
    </SettingsCard>
  )
}
