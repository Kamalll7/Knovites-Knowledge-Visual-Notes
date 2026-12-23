import { Suspense, lazy, useEffect, useState } from 'react'
import { HashRouter, Link, Route, Routes, useLocation } from 'react-router'
import { AppShell } from '@/app/AppShell'
import { ErrorBoundary } from '@/app/ErrorBoundary'
import { ThemeProvider } from '@/app/ThemeProvider'
import { HomeMapRoute } from '@/app/HomeMapRoute'
import { SearchContext } from '@/app/search/search-context'
import { createSearchService } from '@/app/search/search-service'
import { SyncUiProvider } from '@/app/sync/SyncUiProvider'
import { SyncContext } from '@/app/sync/sync-context'
import {
  createInertSyncStore,
  createSyncController,
  type SyncController,
} from '@/app/sync/sync-store'
import { ToastHost } from '@/app/ToastHost'
import {
  createDexieWorkspaceAdapter,
  createUnavailableStorageAdapter,
  createWorkspaceStore,
  type WorkspaceStoreApi,
} from '@/app/store'
import { WorkspaceStoreContext } from '@/app/workspace-context'
import { VIRTUAL_ROOT_ID } from '@/domain/tree'
import { NodePageRoute } from '@/app/NodePageRoute'
import { SettingsPage } from '@/features/settings/SettingsPage'
import { en } from '@/i18n/en'
import {
  createBrowserTabLockCoordinator,
  createKnovitesDatabase,
  requestPersistentStorage,
  type TabLockCoordinator,
} from '@/storage'
import { Button } from '@/ui/components/button'

const DevMapRoute = import.meta.env.DEV ? lazy(() => import('@/app/DevMapRoute')) : null

function NotFoundPlaceholder() {
  return (
    <section className="mx-auto my-12 max-w-md rounded-lg border border-border bg-card p-6 text-center shadow-sm">
      <h1 className="text-lg font-semibold text-foreground">{en.notFound.title}</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">{en.notFound.description}</p>
      <Button asChild size="sm" className="mt-4">
        <Link to="/">{en.notFound.backToMap}</Link>
      </Button>
    </section>
  )
}

function AppRoutes() {
  const location = useLocation()

  return (
    <Routes>
      <Route
        path="/"
        element={
          <ErrorBoundary resetKey={location.pathname}>
            <HomeMapRoute />
          </ErrorBoundary>
        }
      />
      {DevMapRoute ? (
        <Route
          path="/__dev/map"
          element={
            <ErrorBoundary resetKey={location.pathname}>
              <Suspense
                fallback={<div className="p-4 text-sm text-muted-foreground">Loading…</div>}
              >
                <DevMapRoute />
              </Suspense>
            </ErrorBoundary>
          }
        />
      ) : null}
      <Route
        path="/home"
        element={
          <ErrorBoundary resetKey={location.pathname}>
            <NodePageRoute forcedNodeId={VIRTUAL_ROOT_ID} />
          </ErrorBoundary>
        }
      />
      <Route
        path="/n/:nodeId"
        element={
          <ErrorBoundary resetKey={location.pathname}>
            <NodePageRoute />
          </ErrorBoundary>
        }
      />
      <Route
        path="/settings"
        element={
          <ErrorBoundary resetKey={location.pathname}>
            <SettingsPage />
          </ErrorBoundary>
        }
      />
      <Route
        path="*"
        element={
          <ErrorBoundary resetKey={location.pathname}>
            <NotFoundPlaceholder />
          </ErrorBoundary>
        }
      />
    </Routes>
  )
}

function detectIndexedDb(): boolean {
  try {
    return typeof window !== 'undefined' && window.indexedDB != null
  } catch {
    return false
  }
}

function createDefaultWorkspaceRuntime(): {
  store: WorkspaceStoreApi
  coordinator: TabLockCoordinator | null
  sync: SyncController | null
} {
  if (!detectIndexedDb()) {
    return {
      store: createWorkspaceStore({
        storage: createUnavailableStorageAdapter('IndexedDB is unavailable in this environment.'),
      }),
      coordinator: null,
      sync: null,
    }
  }

  const db = createKnovitesDatabase()
  const coordinator = createBrowserTabLockCoordinator()
  let storeRef: WorkspaceStoreApi | null = null

  const store = createWorkspaceStore({
    storage: createDexieWorkspaceAdapter(db),
    initialLockSupported: coordinator.isSupported(),
    onTakeOverWriter: async () => {
      await coordinator.takeOver()
      await storeRef?.getState().hydrate()
    },
  })
  storeRef = store

  return {
    store,
    coordinator,
    sync: createSyncController({ db, workspace: store }),
  }
}

export interface AppProps {
  workspaceStore?: WorkspaceStoreApi
}

export function App({ workspaceStore }: AppProps) {
  const [{ store, coordinator, sync }] = useState(() => {
    if (workspaceStore) {
      return { store: workspaceStore, coordinator: null, sync: null }
    }
    return createDefaultWorkspaceRuntime()
  })

  const [syncStore] = useState(() => sync?.store ?? createInertSyncStore())

  const [search] = useState(() => createSearchService(store))
  useEffect(() => search.start(), [search])

  // Errors outside of rendering, which no error boundary sees (`FR-SET-04`).
  useEffect(() => {
    const report = (code: string, error: unknown) => {
      if (error instanceof Error) store.getState().reportError(code, error)
    }
    const handleError = (event: ErrorEvent) => report('app_error', event.error)
    const handleRejection = (event: PromiseRejectionEvent) => report('app_error', event.reason)
    window.addEventListener('error', handleError)
    window.addEventListener('unhandledrejection', handleRejection)
    return () => {
      window.removeEventListener('error', handleError)
      window.removeEventListener('unhandledrejection', handleRejection)
    }
  }, [store])

  useEffect(() => {
    if (!coordinator) return

    let active = true
    void requestPersistentStorage()

    const handlePageHide = () => {
      void coordinator.release()
    }
    window.addEventListener('pagehide', handlePageHide)
    const handleConnectivity = () => sync?.setOnline(navigator.onLine)
    const handleVisibility = () => sync?.setVisible(document.visibilityState === 'visible')
    handleConnectivity()
    window.addEventListener('online', handleConnectivity)
    window.addEventListener('offline', handleConnectivity)
    document.addEventListener('visibilitychange', handleVisibility)

    void coordinator.acquire((role) => {
      if (!active) return
      const isReadOnly = role === 'readonly'
      store.getState().setReadOnlyTab(isReadOnly)
      const loaded =
        !store.getState().hydrated || !isReadOnly ? store.getState().hydrate() : Promise.resolve()
      // Sync works on top of the loaded notes, and only in the tab that may write.
      void loaded
        .then(() => (active ? sync?.start(role) : undefined))
        // The storage banner explains the failure; the map must still offer what works.
        .catch(() => sync?.store.setState({ ready: true }))
    })

    return () => {
      active = false
      window.removeEventListener('pagehide', handlePageHide)
      window.removeEventListener('online', handleConnectivity)
      window.removeEventListener('offline', handleConnectivity)
      document.removeEventListener('visibilitychange', handleVisibility)
      sync?.stop()
      store.getState().dispose()
      void coordinator.release()
    }
  }, [store, coordinator, sync])

  return (
    <WorkspaceStoreContext.Provider value={store}>
      <ThemeProvider defaultTheme="dark">
        <ToastHost>
          <SyncContext.Provider value={syncStore}>
            <SearchContext.Provider value={search}>
              <HashRouter>
                <SyncUiProvider>
                  <AppShell>
                    <AppRoutes />
                  </AppShell>
                </SyncUiProvider>
              </HashRouter>
            </SearchContext.Provider>
          </SyncContext.Provider>
        </ToastHost>
      </ThemeProvider>
    </WorkspaceStoreContext.Provider>
  )
}
