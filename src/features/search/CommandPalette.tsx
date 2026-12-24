import { ChevronLeft, CornerDownLeft, Search } from 'lucide-react'
import { Dialog as RadixDialog } from 'radix-ui'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { useExportZip } from '@/app/export/useExportZip'
import { buildMapFocusState } from '@/app/map-focus'
import { useMapOrientationPreference } from '@/app/map-preferences'
import { useSync } from '@/app/sync/sync-context'
import { useNodeSearch } from '@/app/search/search-context'
import { getPageRouteForNode } from '@/app/store'
import { useTheme } from '@/app/theme-context'
import { useWorkspaceStore } from '@/app/workspace-context'
import type { SearchHit } from '@/domain/search'
import { VIRTUAL_ROOT_ID, ancestorTitles, isVirtualRootId } from '@/domain/tree'
import { MAP_PATH, resolveOpenPageId } from '@/features/search/palette-context'
import { en } from '@/i18n/en'
import { useReturnFocus } from '@/ui/lib/use-return-focus'
import { NodeChip } from '@/ui/components/node-chip'
import { branchColorOf } from '@/ui/lib/branch-color'
import { cn } from '@/ui/lib/utils'

interface PaletteCommand {
  readonly id: string
  readonly label: string
  /** Why the command cannot run now; it stays listed but is skipped by the keyboard. */
  readonly unavailable?: string
  readonly run: () => void
}

type PaletteItem =
  | { readonly kind: 'node'; readonly id: string; readonly hit: SearchHit }
  | { readonly kind: 'command'; readonly id: string; readonly command: PaletteCommand }

const NEW_NODE_TITLE_MAX = 200

function PaletteBody({
  onClose,
  onShowShortcuts,
}: {
  readonly onShowShortcuts: () => void
  /** `leaving` is true when the choice shows something else, so focus should not go back. */
  readonly onClose: (leaving: boolean) => void
}) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const { toggleTheme } = useTheme()
  const { toggleOrientation } = useMapOrientationPreference()
  const tree = useWorkspaceStore((s) => s.tree)
  const homeTitle = useWorkspaceStore((s) => s.rootHome.title)
  const mapFocusId = useWorkspaceStore((s) => s.mapFocusId)
  const readOnly = useWorkspaceStore((s) => s.isReadOnlyTab || s.storageError !== null)
  const storageBroken = useWorkspaceStore((s) => s.storageError !== null)
  const createNode = useWorkspaceStore((s) => s.createNode)
  const connected = useSync((s) => s.connection !== null)
  const syncNow = useSync((s) => s.syncNow)
  const exportZip = useExportZip()

  const [mode, setMode] = useState<'search' | 'new-node'>('search')
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const savingRef = useRef(false)
  const earlyEnterRef = useRef<{ query: string; inverse: boolean } | null>(null)
  const listId = useId()
  const listRef = useRef<HTMLDivElement>(null)
  const { hits, pending } = useNodeSearch(mode === 'search' ? query : '')

  const onMap = pathname === MAP_PATH
  const openPageId = resolveOpenPageId(pathname, tree)
  // New nodes go under the page that is open, or under the node focused on the map.
  const parentId = openPageId ?? (tree.nodes[mapFocusId] ? mapFocusId : VIRTUAL_ROOT_ID)
  const titleOf = (id: string) =>
    isVirtualRootId(id) ? homeTitle : tree.nodes[id]?.meta.title || tree.nodes[id]?.slug || ''
  const pathOf = (id: string) => [homeTitle, ...ancestorTitles(tree, id)].join(' / ')

  const focusOnMap = (id: string) =>
    void navigate(MAP_PATH, { state: buildMapFocusState(id), replace: onMap })
  const openPage = (id: string) => void navigate(getPageRouteForNode(id))

  /** On the map `Enter` focuses and `Alt+Enter` opens; elsewhere the other way round (`FR-SRC-04`). */
  const goToNode = (id: string, inverse: boolean) => {
    onClose(true)
    if (onMap !== inverse) focusOnMap(id)
    else openPage(id)
  }

  const commands: readonly PaletteCommand[] = [
    {
      id: 'new-node',
      label: en.search.commands.newNode,
      ...(readOnly ? { unavailable: en.search.readOnly } : {}),
      run: () => {
        setMode('new-node')
        setQuery('')
        setError(null)
      },
    },
    {
      id: 'go-to-map',
      label: en.search.commands.goToMap,
      run: () => {
        onClose(true)
        focusOnMap(openPageId ?? mapFocusId)
      },
    },
    {
      id: 'toggle-layout',
      label: en.search.commands.toggleLayout,
      run: () => {
        onClose(true)
        toggleOrientation()
        if (!onMap) focusOnMap(openPageId ?? mapFocusId)
      },
    },
    {
      id: 'sync-now',
      label: en.search.commands.syncNow,
      ...(readOnly
        ? { unavailable: en.search.readOnly }
        : connected
          ? {}
          : { unavailable: en.search.notConnected }),
      run: () => {
        onClose(true)
        void syncNow()
      },
    },
    {
      id: 'open-settings',
      label: en.search.commands.openSettings,
      run: () => {
        onClose(true)
        void navigate('/settings')
      },
    },
    {
      id: 'toggle-theme',
      label: en.search.commands.toggleTheme,
      run: () => {
        onClose(false)
        toggleTheme()
      },
    },
    {
      id: 'export-zip',
      label: en.search.commands.exportZip,
      ...(storageBroken ? { unavailable: en.storageBanner.errorTitle } : {}),
      run: () => {
        onClose(false)
        void exportZip()
      },
    },
    {
      id: 'shortcuts',
      label: en.search.commands.shortcuts,
      run: () => {
        onClose(true)
        onShowShortcuts()
      },
    },
  ]

  const needle = query.trim().toLowerCase()
  const nodeItems: readonly PaletteItem[] = hits
    .filter((hit) => isVirtualRootId(hit.id) || tree.nodes[hit.id])
    .map((hit) => ({ kind: 'node', id: `node-${hit.id}`, hit }))
  const commandItems: readonly PaletteItem[] = commands
    .filter((command) => command.label.toLowerCase().includes(needle))
    .map((command) => ({ kind: 'command', id: `command-${command.id}`, command }))
  const items = mode === 'search' ? [...nodeItems, ...commandItems] : []
  const enabled = items.flatMap((item, index) =>
    item.kind === 'command' && item.command.unavailable ? [] : [index],
  )
  const active = enabled.includes(activeIndex) ? activeIndex : (enabled[0] ?? -1)
  const optionId = (index: number) => `${listId}-${index}`

  const activate = (item: PaletteItem | undefined, inverse: boolean) => {
    if (!item) return
    if (item.kind === 'node') goToNode(item.hit.id, inverse)
    else if (!item.command.unavailable) item.command.run()
  }

  const submitNewNode = async () => {
    const title = query.trim()
    if (title.length === 0) return setError(en.nodePage.titleRequired)
    if (savingRef.current) return
    savingRef.current = true
    const result = await createNode({
      title,
      parentId: isVirtualRootId(parentId) ? null : parentId,
    })
    savingRef.current = false
    if (!result.ok) return setError(result.message)
    onClose(true)
    if (openPageId !== null) openPage(result.nodeId)
    else focusOnMap(result.nodeId)
  }

  const move = (step: number) => {
    if (enabled.length === 0) return
    const at = enabled.indexOf(active)
    const next = enabled[(at + step + enabled.length) % enabled.length]!
    setActiveIndex(next)
    listRef.current
      ?.querySelector(`[id="${optionId(next)}"]`)
      ?.scrollIntoView?.({ block: 'nearest' })
  }

  const leaveNewNode = () => {
    setMode('search')
    setQuery('')
    setError(null)
    setActiveIndex(0)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    if (mode === 'new-node') {
      if (event.key === 'Enter') {
        event.preventDefault()
        void submitNewNode()
      } else if (event.key === 'Backspace' && query === '') {
        event.preventDefault()
        leaveNewNode()
      }
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      move(event.key === 'ArrowDown' ? 1 : -1)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      // Results of an older query must not be opened by a fast Enter.
      if (!pending) activate(items[active], event.altKey)
      else earlyEnterRef.current = { query, inverse: event.altKey }
    }
  }

  // Enter pressed before the answer arrived: run it on the answer to exactly that query.
  useEffect(() => {
    const waiting = earlyEnterRef.current
    if (pending || waiting === null) return
    earlyEnterRef.current = null
    if (waiting.query === query) activate(items[active], waiting.inverse)
  })

  const newNode = mode === 'new-node'
  return (
    <>
      <div className="flex items-center gap-3 border-b border-border px-4">
        {newNode ? (
          <button
            type="button"
            aria-label={en.search.back}
            onClick={leaveNewNode}
            className="rounded-sm p-0.5 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
          </button>
        ) : (
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        )}
        <input
          key={mode}
          type="text"
          autoFocus
          data-testid="palette-input"
          {...(newNode
            ? { 'aria-label': en.nodePage.titleLabel, maxLength: NEW_NODE_TITLE_MAX }
            : {
                role: 'combobox',
                'aria-label': en.search.label,
                'aria-expanded': true,
                'aria-controls': listId,
                'aria-autocomplete': 'list' as const,
                'aria-activedescendant': active >= 0 ? optionId(active) : undefined,
              })}
          placeholder={newNode ? en.search.newNodePlaceholder : en.search.placeholder}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setActiveIndex(0)
            setError(null)
          }}
          onKeyDown={handleKeyDown}
          className="h-14 min-w-0 flex-1 bg-transparent text-lg text-foreground outline-none placeholder:text-muted-foreground"
        />
      </div>

      {newNode ? (
        <div className="px-3 py-3 text-xs text-muted-foreground">
          <p data-testid="palette-new-node-parent">
            {en.search.newNodeUnder}{' '}
            <span className="font-medium text-foreground">
              {isVirtualRootId(parentId) ? homeTitle : `${pathOf(parentId)} / ${titleOf(parentId)}`}
            </span>
          </p>
          {error ? (
            <p role="alert" className="mt-1.5 text-destructive">
              {error}
            </p>
          ) : null}
        </div>
      ) : (
        <div
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label={en.search.results}
          aria-busy={pending}
          data-testid="palette-list"
          className="max-h-[min(60vh,26rem)] overflow-y-auto p-1.5"
        >
          {needle && nodeItems.length === 0 ? (
            <p className="px-2 py-3 text-xs text-muted-foreground" role="presentation">
              {pending ? en.search.searching : en.search.noResults}
            </p>
          ) : null}
          {items.map((item, index) => {
            const common = {
              id: optionId(index),
              role: 'option' as const,
              'aria-selected': index === active,
              onMouseMove: () => {
                if (enabled.includes(index) && index !== active) setActiveIndex(index)
              },
              onClick: (event: MouseEvent) => activate(item, event.altKey),
            }
            const className = cn(
              'cursor-pointer rounded-sm px-2.5 py-2',
              index === active && 'bg-secondary',
            )
            if (item.kind === 'command') {
              const { label, unavailable } = item.command
              return (
                <div
                  key={item.id}
                  {...common}
                  data-testid={`palette-${item.id}`}
                  aria-disabled={unavailable !== undefined}
                  className={cn(
                    className,
                    'flex items-center justify-between gap-2 text-sm text-foreground',
                    unavailable && 'cursor-default text-muted-foreground',
                    index === nodeItems.length && index > 0 && 'mt-2',
                  )}
                >
                  <span>{label}</span>
                  {unavailable ? <span className="text-xs">{unavailable}</span> : null}
                </div>
              )
            }
            const { id, snippet } = item.hit
            const node = tree.nodes[id]
            return (
              <div key={item.id} {...common} data-testid="palette-node" className={className}>
                <div className="flex items-center gap-2">
                  <NodeChip
                    title={titleOf(id)}
                    color={branchColorOf(tree, id)}
                    className="max-w-[60%]"
                  />
                  {node ? (
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {en.nodePage.types[node.meta.type]}
                    </span>
                  ) : null}
                  {node ? (
                    <span className="min-w-0 flex-1 truncate text-right text-xs text-muted-foreground">
                      {pathOf(id)}
                    </span>
                  ) : null}
                </div>
                {snippet ? (
                  <p
                    data-testid="palette-snippet"
                    className="mt-1 truncate px-2.5 text-[13px] text-muted-foreground"
                  >
                    {snippet.map((part, i) =>
                      part.match ? (
                        <mark key={i} className="bg-transparent font-bold text-foreground">
                          {part.text}
                        </mark>
                      ) : (
                        part.text
                      ),
                    )}
                  </p>
                ) : null}
              </div>
            )
          })}
        </div>
      )}

      <p className="flex items-center gap-1.5 border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
        <CornerDownLeft className="size-3" aria-hidden="true" />
        {newNode ? en.search.hintCreate : onMap ? en.search.hintMap : en.search.hintPage}
      </p>
    </>
  )
}

/** Search and commands in one dialog, opened with `Ctrl/Cmd+K` (`FR-SRC-01`, `02`, `04`). */
export function CommandPalette({
  open,
  onOpenChange,
  onReturnFocus,
  onShowShortcuts,
}: {
  readonly onShowShortcuts: () => void
  readonly open: boolean
  /** Puts focus back where it was; called when nothing else took over. */
  readonly onReturnFocus: () => void
  readonly onOpenChange: (open: boolean) => void
}) {
  const leavingRef = useRef(false)
  useReturnFocus(open, () => {
    // After leaving, the old control may be gone, and `Enter` on the search button would reopen this.
    if (leavingRef.current) document.getElementById('main-content')?.focus()
    else onReturnFocus()
  })

  if (!open) return null
  return (
    <RadixDialog.Root
      open
      onOpenChange={(next) => {
        leavingRef.current = false
        onOpenChange(next)
      }}
    >
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="ui-overlay fixed inset-0 z-50 bg-(--scrim)" />
        <RadixDialog.Content
          data-testid="command-palette"
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => event.preventDefault()}
          className="ui-dialog fixed top-[12vh] left-1/2 z-50 w-[min(94vw,42rem)] -translate-x-1/2 overflow-hidden rounded-md border border-border bg-card text-card-foreground shadow-(--shadow-raised) outline-none"
        >
          <RadixDialog.Title className="sr-only">{en.search.label}</RadixDialog.Title>
          <PaletteBody
            onShowShortcuts={onShowShortcuts}
            onClose={(leaving) => {
              leavingRef.current = leaving
              onOpenChange(false)
            }}
          />
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  )
}
