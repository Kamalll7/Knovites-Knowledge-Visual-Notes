import { useSync } from '@/app/sync/sync-context'
import { useWorkspaceStore } from '@/app/workspace-context'
import { MapRoute } from '@/features/map/MapRoute'
import { WelcomeActions } from '@/features/onboarding/WelcomeActions'
import { SyncProgress } from '@/features/sync-status/SyncProgress'
import { en } from '@/i18n/en'

/** The map, with the first steps while there is nothing on it (`FR-ONB-01`, `FR-ONB-08`). */
export function HomeMapRoute() {
  const ready = useSync((s) => s.ready)
  const connected = useSync((s) => s.connection !== null)
  const transferring = useSync((s) => s.importing && s.running !== null)
  const readOnly = useWorkspaceStore((s) => s.isReadOnlyTab || s.storageError !== null)

  if (transferring) {
    return (
      <MapRoute
        welcome={{
          message: en.welcome.importBody,
          hideCreate: true,
          actions: (
            <div className="w-72 text-left">
              <SyncProgress />
            </div>
          ),
        }}
      />
    )
  }
  if (!connected && !readOnly) {
    // Until the saved connection is known, no button may appear that changes a moment later.
    return (
      <MapRoute
        welcome={{
          message: en.welcome.body,
          actions: ready ? <WelcomeActions /> : null,
          hideCreate: !ready,
        }}
      />
    )
  }
  return <MapRoute />
}
