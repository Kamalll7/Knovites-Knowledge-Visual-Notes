import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { ConflictElementPreview } from '@/app/sync/ConflictElementPreview'
import { SyncContext, useSync } from '@/app/sync/sync-context'
import { saveOpenEdits } from '@/app/sync/sync-store'
import { SyncUiContext, type SyncUi } from '@/app/sync/sync-ui-context'
import { useToast } from '@/app/toast-context'
import { WorkspaceStoreContext } from '@/app/workspace-context'
import { ConnectDialog } from '@/features/onboarding/ConnectDialog'
import { ConflictDialog } from '@/features/sync-status/ConflictDialog'
import { SyncPanel } from '@/features/sync-status/SyncPanel'
import { SyncProgress } from '@/features/sync-status/SyncProgress'
import { en } from '@/i18n/en'
import { useReturnFocus } from '@/ui/lib/use-return-focus'

type Surface = 'connect' | 'panel' | 'conflicts'

/** Sync dialogs, notifications, and `Ctrl/Cmd+S` for the whole app (`FR-SYNC-01`, `04`, `08`). */
export function SyncUiProvider({ children }: { readonly children: ReactNode }) {
  const syncStore = useContext(SyncContext)
  const workspace = useContext(WorkspaceStoreContext)
  const { notify } = useToast()
  const event = useSync((s) => s.event)
  const hasConflicts = useSync((s) => s.conflicts.length > 0)
  const [surface, setSurface] = useState<Surface | null>(null)
  const returnToRef = useRef<HTMLElement | null>(null)

  const ui = useMemo<SyncUi>(() => {
    const open = (next: Surface) => {
      setSurface((current) => {
        if (current === null) {
          const element = document.activeElement
          returnToRef.current = element instanceof HTMLElement ? element : null
        }
        return next
      })
    }
    return {
      openConnect: () => {
        if (workspace?.getState().isReadOnlyTab) {
          notify({ title: en.connect.problem['read-only-tab'], variant: 'warning' })
        } else open('connect')
      },
      openPanel: () => open('panel'),
      openConflicts: () => open('conflicts'),
    }
  }, [notify, workspace])
  const close = useCallback(() => setSurface(null), [])

  const shown = surface === 'conflicts' && !hasConflicts ? null : surface
  useReturnFocus(
    shown !== null,
    useCallback(() => returnToRef.current?.focus(), []),
  )

  useEffect(() => {
    if (!event) return
    syncStore.getState().clearEvent()
    if (event.kind === 'pulled') notify({ title: en.sync.toast.pulled })
    else if (event.kind === 'conflict') {
      notify({
        title: en.sync.toast.conflictTitle,
        description: en.sync.toast.conflictBody,
        variant: 'warning',
        durationMs: 12_000,
        action: {
          label: en.sync.toast.review,
          altText: en.sync.toast.review,
          onClick: ui.openConflicts,
        },
      })
    } else {
      notify({
        title: en.sync.toast.problemTitle,
        description: en.sync.problem[event.problem],
        variant: 'error',
        durationMs: 12_000,
        action: {
          label: en.sync.toast.details,
          altText: en.sync.toast.details,
          onClick: ui.openPanel,
        },
      })
    }
  }, [event, notify, syncStore, ui])

  useEffect(() => {
    const handleKeyDown = (keyEvent: KeyboardEvent) => {
      const mod = keyEvent.ctrlKey || keyEvent.metaKey
      if (!mod || keyEvent.shiftKey || keyEvent.altKey || keyEvent.key.toLowerCase() !== 's') return
      // Never the browser's "Save page" dialog, also while a dialog of ours is open.
      keyEvent.preventDefault()
      if (keyEvent.repeat || !workspace) return
      if (syncStore.getState().connection !== null) {
        void syncStore.getState().syncNow()
        return
      }
      saveOpenEdits(workspace).then(
        () =>
          notify({
            title: en.sync.toast.savedLocally,
            description: en.sync.toast.savedLocallyBody,
          }),
        // The banner about storage already explains why nothing can be saved.
        () => {},
      )
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [notify, syncStore, workspace])

  return (
    <SyncUiContext.Provider value={ui}>
      {children}
      {shown === 'connect' ? <ConnectDialog onClose={close} progress={<SyncProgress />} /> : null}
      {shown === 'panel' ? (
        <SyncPanel
          onClose={close}
          onReviewConflicts={ui.openConflicts}
          onChangeToken={ui.openConnect}
        />
      ) : null}
      {shown === 'conflicts' ? (
        <ConflictDialog
          onClose={close}
          renderElement={(nodeId, element) => (
            <ConflictElementPreview nodeId={nodeId} element={element} />
          )}
        />
      ) : null}
    </SyncUiContext.Provider>
  )
}
