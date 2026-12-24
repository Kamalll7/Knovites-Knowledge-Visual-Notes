import { Moon, Search, Sun } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { NavLink } from 'react-router'
import { HeaderSlotContext } from '@/app/header-slot-context'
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
import { BrandMark } from '@/ui/components/brand-mark'
import { Button } from '@/ui/components/button'
import { IS_MAC } from '@/ui/lib/platform'
import { useReturnFocus } from '@/ui/lib/use-return-focus'
import { cn } from '@/ui/lib/utils'

const NAV_ITEMS = [
  { to: '/', label: en.nav.map },
  { to: '/settings', label: en.nav.settings },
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
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null)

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
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <a
        href="#main-content"
        onClick={(event) => {
          event.preventDefault()
          document.getElementById('main-content')?.focus()
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-sm focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >
        {en.app.skipToContent}
      </a>

      <header className="z-30 flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2 px-3 py-2.5 sm:px-4">
        <div className="flex items-center gap-4">
          <NavLink
            to="/"
            aria-label={en.app.name}
            title={en.app.name}
            className="rounded-sm transition-opacity duration-100 hover:opacity-80"
          >
            <BrandMark className="size-7" />
          </NavLink>
          <nav aria-label={en.nav.primaryNavLabel} className="flex items-center gap-3.5">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end
                className={({ isActive }) =>
                  cn(
                    'rounded-sm text-sm font-medium transition-colors duration-100',
                    isActive ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                  )
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
        </div>

        <div
          ref={setHeaderSlot}
          className="order-last flex min-w-0 basis-full items-center empty:hidden xl:order-none xl:flex-1 xl:basis-0"
        />

        <div className="ml-auto flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            data-testid="open-search"
            aria-keyshortcuts="Control+K Meta+K"
            title={`${en.search.open} (${SEARCH_KEYS})`}
            onClick={() => search.setOpen(true)}
          >
            <Search aria-hidden="true" />
            <span className="sr-only sm:not-sr-only">{en.search.open}</span>
            <kbd className="hidden font-sans text-xs text-muted-foreground md:inline">
              {SEARCH_KEYS}
            </kbd>
          </Button>
          <SyncIndicator onClick={connected ? syncUi.openPanel : syncUi.openConnect} />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={isDark ? en.theme.switchToLight : en.theme.switchToDark}
            title={isDark ? en.theme.switchToLight : en.theme.switchToDark}
            onClick={toggleTheme}
          >
            {isDark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
          </Button>
        </div>
      </header>

      <StorageStatusBanner />

      <main
        id="main-content"
        tabIndex={-1}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto outline-none"
      >
        <HeaderSlotContext value={headerSlot}>{children}</HeaderSlotContext>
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
