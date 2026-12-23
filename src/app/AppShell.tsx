import { Compass, Moon, Search, Settings, Sun } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { NavLink } from 'react-router'
import { useShortcutsDialog } from '@/app/useShortcutsDialog'
import { useSearchDialog } from '@/app/search/useSearchDialog'
import { useSync } from '@/app/sync/sync-context'
import { useSyncUi } from '@/app/sync/sync-ui-context'
import { StorageStatusBanner } from '@/app/StorageStatusBanner'
import { UNDO_DELETE_TIMEOUT_MS } from '@/app/store'
import { useTheme } from '@/app/theme-context'
import { useToast } from '@/app/toast-context'
import { useWorkspaceStore } from '@/app/workspace-context'
import { CommandPalette } from '@/features/search/CommandPalette'
import { ShortcutsDialog } from '@/features/shortcuts/ShortcutsDialog'
import { SyncIndicator } from '@/features/sync-status/SyncIndicator'
import { en } from '@/i18n/en'
import { Button } from '@/ui/components/button'
import { IS_MAC } from '@/ui/lib/platform'
import { useReturnFocus } from '@/ui/lib/use-return-focus'
import { cn } from '@/ui/lib/utils'

const NAV_ITEMS = [
  { to: '/', label: en.nav.map, icon: Compass, end: true },
  { to: '/settings', label: en.nav.settings, icon: Settings, end: true },
] as const

const SEARCH_KEYS = IS_MAC ? '⌘K' : 'Ctrl K'

export function AppShell({ children }: { children: ReactNode }) {
  const { resolvedTheme, toggleTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const { notify, dismiss } = useToast()
  const pendingUndoDelete = useWorkspaceStore((state) => state.pendingUndoDelete)
  const lastUndoResult = useWorkspaceStore((state) => state.lastUndoResult)
  const undoDelete = useWorkspaceStore((state) => state.undoDelete)
  const clearLastUndoResult = useWorkspaceStore((state) => state.clearLastUndoResult)
  const search = useSearchDialog()
  const shortcuts = useShortcutsDialog()
  useReturnFocus(shortcuts.open, shortcuts.returnFocus)
  const syncUi = useSyncUi()
  const connected = useSync((state) => state.connection !== null)
  const activeUndoToastIdRef = useRef<string | null>(null)

  useEffect(() => {
    if (activeUndoToastIdRef.current !== null) {
      dismiss(activeUndoToastIdRef.current)
      activeUndoToastIdRef.current = null
    }
    if (pendingUndoDelete !== null) {
      const label = pendingUndoDelete.title || pendingUndoDelete.rootNodeId
      activeUndoToastIdRef.current = notify({
        title: `${en.undoToast.deletedPrefix} "${label}"`,
        durationMs: UNDO_DELETE_TIMEOUT_MS,
        countdown: true,
        action: {
          label: en.undoToast.undoButton,
          altText: en.undoToast.undoButton,
          onClick: () => {
            void undoDelete()
          },
        },
      })
    }
  }, [pendingUndoDelete, undoDelete, notify, dismiss])

  useEffect(() => {
    if (!lastUndoResult || !lastUndoResult.restored) return
    if (
      lastUndoResult.restoredPath &&
      (lastUndoResult.slugChanged ||
        lastUndoResult.promotedToRoot ||
        lastUndoResult.parentPathChanged)
    ) {
      notify({
        title: `${en.undoToast.restoredPrefix} "${lastUndoResult.restoredPath}"`,
        description: lastUndoResult.slugChanged
          ? en.undoToast.restoredSlugChangedDescription
          : en.undoToast.restoredParentMovedDescription,
      })
    }
    clearLastUndoResult()
  }, [lastUndoResult, clearLastUndoResult, notify])

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <a
        href="#main-content"
        onClick={(event) => {
          event.preventDefault()
          document.getElementById('main-content')?.focus()
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >
        {en.app.skipToContent}
      </a>

      <header className="sticky top-0 z-30 border-b border-border bg-card/90 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-4">
            <NavLink
              to="/"
              className="flex items-center gap-2 rounded-sm px-1.5 py-1 text-sm font-semibold tracking-tight text-foreground transition-colors hover:text-primary"
            >
              <span
                className="size-2.5 rounded-full bg-primary shadow-[0_0_10px_var(--accent-glow)]"
                aria-hidden="true"
              />
              <span>{en.app.name}</span>
            </NavLink>

            <nav aria-label={en.nav.primaryNavLabel} className="flex items-center gap-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) =>
                      cn(
                        'inline-flex items-center gap-1.5 rounded-sm border px-2.5 py-1.5 text-sm font-medium transition-colors',
                        isActive
                          ? 'border-primary/40 bg-primary/15 text-foreground'
                          : 'border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                      )
                    }
                  >
                    <Icon className="size-4" aria-hidden="true" />
                    <span>{item.label}</span>
                  </NavLink>
                )
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="open-search"
              aria-keyshortcuts="Control+K Meta+K"
              title={`${en.search.open} (${SEARCH_KEYS})`}
              onClick={() => search.setOpen(true)}
            >
              <Search className="size-4" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">{en.search.open}</span>
              <kbd className="hidden font-sans text-[11px] text-muted-foreground md:inline">
                {SEARCH_KEYS}
              </kbd>
            </Button>
            <SyncIndicator onClick={connected ? syncUi.openPanel : syncUi.openConnect} />

            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={isDark ? en.theme.switchToLight : en.theme.switchToDark}
              onClick={toggleTheme}
            >
              {isDark ? (
                <>
                  <Sun className="size-4" aria-hidden="true" />
                  <span className="hidden sm:inline">{en.theme.light}</span>
                </>
              ) : (
                <>
                  <Moon className="size-4" aria-hidden="true" />
                  <span className="hidden sm:inline">{en.theme.dark}</span>
                </>
              )}
            </Button>
          </div>
        </div>
      </header>

      <StorageStatusBanner />

      <main id="main-content" tabIndex={-1} className="flex flex-1 flex-col outline-none">
        {children}
      </main>

      <CommandPalette
        open={search.open}
        onOpenChange={search.setOpen}
        onReturnFocus={search.returnFocus}
        onShowShortcuts={shortcuts.show}
      />
      {shortcuts.open ? <ShortcutsDialog onClose={shortcuts.close} /> : null}
    </div>
  )
}
