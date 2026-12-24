import {
  AlertTriangle,
  ArrowLeft,
  Check,
  FileWarning,
  Home,
  Loader2,
  Lock,
  PanelRightClose,
  PanelRightOpen,
} from 'lucide-react'
import { useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router'
import { VIRTUAL_ROOT_ID, type Backlink, type TreeNode, type TreeState } from '@/domain/tree'
import { EditableTitle, MetaPickers, TagEditor } from '@/features/page/NodeHeaderFields'
import { LinksTab } from '@/features/page/NodeLinksTab'
import { ChildrenTab, InfoTab } from '@/features/page/NodePanelTabs'
import type { NodePageActions } from '@/features/page/node-page-actions'
import { HeaderSlot } from '@/app/HeaderSlot'
import { buildMapFocusState } from '@/app/map-focus'
import {
  type NodePageSaveStatus,
  type ResolvedNodePageView,
  type RightPanelTab,
} from '@/features/page/page-helpers'
import { en } from '@/i18n/en'
import { Button } from '@/ui/components/button'
import { NodeChip } from '@/ui/components/node-chip'
import { SegmentedMarker } from '@/ui/components/segmented'
import { TrailSeparator } from '@/ui/components/trail-separator'
import { branchColorOf } from '@/ui/lib/branch-color'
import { cn } from '@/ui/lib/utils'

export interface NodePageShellProps {
  readonly view: ResolvedNodePageView
  readonly homeTitle: string
  readonly saveStatus: NodePageSaveStatus
  readonly corrupt: boolean
  readonly newerSchemaVersion?: number
  readonly defaultPanelOpen?: boolean
  readonly canvasSlot: ReactNode
  /** Direct children, in sibling order. */
  /** Latest canvas edit (`null` while loading or when nothing was edited yet). */
  readonly canvasUpdatedAt?: string | null
  readonly tree: TreeState
  readonly backlinks?: readonly Backlink[]
  readonly childNodes?: readonly TreeNode[]
  /** Offered edits; an action that is not allowed for this page is left out. */
  readonly actions?: Partial<NodePageActions>
}

const PANEL_TABS: ReadonlyArray<{ readonly id: RightPanelTab; readonly label: string }> = [
  { id: 'links', label: en.nodePage.linksTab },
  { id: 'children', label: en.nodePage.childrenTab },
  { id: 'info', label: en.nodePage.infoTab },
]

const CRUMB_LINK_CLASS =
  'inline-flex min-w-0 rounded-full transition-opacity duration-100 hover:opacity-80'

function HomeCrumb({ title }: { readonly title: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-2.5 py-0.5 text-[13px] font-semibold text-foreground">
      <Home className="size-3.5" aria-hidden="true" />
      <span>{title}</span>
    </span>
  )
}

function SaveStatusPill({ status }: { readonly status: NodePageSaveStatus }) {
  const label =
    status === 'lazy-empty'
      ? en.nodePage.saveStatus.lazyEmpty
      : status === 'saving'
        ? en.nodePage.saveStatus.saving
        : status === 'saved'
          ? en.nodePage.saveStatus.saved
          : status === 'error'
            ? en.nodePage.saveStatus.error
            : status === 'readonly'
              ? en.nodePage.saveStatus.readonly
              : en.nodePage.saveStatus.idle

  return (
    <span
      data-testid="node-page-save-status"
      data-status={status}
      aria-live="polite"
      className={cn(
        'inline-flex items-center gap-1.5 text-[13px] transition-colors duration-100',
        status === 'error'
          ? 'text-destructive'
          : status === 'saving'
            ? 'text-foreground'
            : 'text-muted-foreground',
      )}
    >
      {status === 'saving' ? (
        <Loader2 className="size-3 animate-spin" aria-hidden="true" />
      ) : status === 'saved' ? (
        <Check className="size-3 text-[var(--success)]" aria-hidden="true" />
      ) : status === 'readonly' ? (
        <Lock className="size-3" aria-hidden="true" />
      ) : null}
      <span>{label}</span>
    </span>
  )
}

export function NodePageCanvasSkeleton() {
  return (
    <div
      data-testid="node-page-canvas-skeleton"
      aria-busy="true"
      aria-label={en.nodePage.loadingCanvas}
      className="flex h-full min-h-[420px] flex-1 flex-col items-center justify-center gap-4 bg-background/60 p-8"
    >
      <div className="grid w-full max-w-2xl gap-4 sm:grid-cols-2">
        <div className="h-36 animate-pulse rounded-sm bg-card p-4">
          <div className="h-4 w-2/3 rounded-[6px] bg-muted" />
          <div className="mt-3 h-3 w-full rounded-[6px] bg-muted/70" />
          <div className="mt-2 h-3 w-5/6 rounded-[6px] bg-muted/70" />
        </div>
        <div className="h-36 animate-pulse rounded-sm bg-card p-4">
          <div className="h-4 w-1/2 rounded-[6px] bg-muted" />
          <div className="mt-3 h-3 w-4/5 rounded-[6px] bg-muted/70" />
          <div className="mt-2 h-3 w-3/5 rounded-[6px] bg-muted/70" />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{en.nodePage.loadingCanvas}</p>
    </div>
  )
}

export function NodePageShell({
  view,
  homeTitle,
  saveStatus,
  corrupt,
  newerSchemaVersion,
  defaultPanelOpen,
  canvasSlot,
  canvasUpdatedAt = null,
  tree,
  backlinks = [],
  childNodes = [],
  actions = {},
}: NodePageShellProps) {
  const [panelOpen, setPanelOpen] = useState<boolean>(() => {
    if (defaultPanelOpen !== undefined) return defaultPanelOpen
    return typeof window !== 'undefined' ? window.innerWidth >= 1280 : true
  })
  const [activeTab, setActiveTab] = useState<RightPanelTab>('links')

  if (view.kind === 'loading') {
    return (
      <section data-testid="node-page-loading" className="flex flex-1 flex-col">
        <NodePageCanvasSkeleton />
      </section>
    )
  }

  if (view.kind === 'not-found') {
    return (
      <section data-testid="node-page-not-found" className="m-auto max-w-md p-6 text-center">
        <FileWarning className="mx-auto size-8 text-muted-foreground" aria-hidden="true" />
        <h1 className="mt-3 text-lg font-semibold text-foreground">{en.nodePage.notFoundTitle}</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">{en.nodePage.notFoundDescription}</p>
        <p className="mt-2 font-mono text-xs text-muted-foreground">{view.nodeId}</p>
        <Button asChild size="sm" className="mt-5">
          <Link to="/">
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>{en.nodePage.backToMap}</span>
          </Link>
        </Button>
      </section>
    )
  }

  const isHome = view.kind === 'home'
  const nodeRecord = view.kind === 'node' ? view.node : undefined
  const branch = branchColorOf(tree, view.nodeId)
  return (
    <section
      data-testid="node-page"
      data-node-id={view.nodeId}
      className="flex min-h-0 flex-1 flex-col"
      style={{ '--branch': branch ?? 'var(--accent)' } as CSSProperties}
    >
      <HeaderSlot>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5">
          <Button asChild variant="ghost" size="sm">
            <Link to="/" state={buildMapFocusState(view.nodeId)}>
              <ArrowLeft aria-hidden="true" />
              <span>{en.nodePage.backToMap}</span>
            </Link>
          </Button>
          <nav
            aria-label={en.nodePage.breadcrumb}
            data-testid="node-page-breadcrumb"
            className="flex min-w-0 flex-wrap items-center"
          >
            {isHome ? (
              <HomeCrumb title={homeTitle} />
            ) : view.kind === 'node' ? (
              <>
                <Link to={`/n/${VIRTUAL_ROOT_ID}`} className={CRUMB_LINK_CLASS}>
                  <HomeCrumb title={homeTitle} />
                </Link>
                {view.ancestors.map((ancestor) => (
                  <span key={ancestor.id} className="inline-flex min-w-0 items-center">
                    <TrailSeparator color={branch} />
                    <Link to={ancestor.route} className={CRUMB_LINK_CLASS}>
                      <NodeChip
                        title={ancestor.title}
                        color={branchColorOf(tree, ancestor.id)}
                        quiet
                      />
                    </Link>
                  </span>
                ))}
                {/* The large title right below says the same, so a narrow screen leaves it out. */}
                <span className="hidden min-w-0 items-center sm:inline-flex">
                  <TrailSeparator color={branch} />
                  <NodeChip title={view.title} color={branch} />
                </span>
              </>
            ) : null}
          </nav>
        </div>
      </HeaderSlot>

      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 pr-4 pb-3">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          {/* The branch arrives from the map and ends at this title. */}
          <span
            aria-hidden="true"
            className="page-limb mt-4 h-1.5 w-5 shrink-0 rounded-r-full bg-(--branch) sm:w-9"
          />
          <div className="min-w-0 flex-1 space-y-1.5">
            <EditableTitle
              key={view.nodeId}
              title={view.title}
              onRename={nodeRecord ? actions.rename : undefined}
            />
            <div className="flex flex-wrap items-center gap-1.5">
              {nodeRecord ? (
                <>
                  <MetaPickers
                    key={`meta-${view.nodeId}`}
                    type={nodeRecord.meta.type}
                    status={nodeRecord.meta.status}
                    onUpdateMeta={actions.updateMeta}
                  />
                  <TagEditor
                    key={`tags-${view.nodeId}`}
                    tags={nodeRecord.meta.tags}
                    onUpdateMeta={actions.updateMeta}
                  />
                </>
              ) : isHome ? (
                <span className="text-sm text-muted-foreground">{en.nodePage.homeBadge}</span>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 pt-1.5 pl-8 sm:pl-0">
          <SaveStatusPill status={saveStatus} />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="node-page-panel-toggle"
            aria-expanded={panelOpen}
            aria-controls="node-page-side-panel"
            aria-label={panelOpen ? en.nodePage.hidePanel : en.nodePage.showPanel}
            onClick={() => setPanelOpen((prev) => !prev)}
          >
            {panelOpen ? (
              <PanelRightClose aria-hidden="true" />
            ) : (
              <PanelRightOpen aria-hidden="true" />
            )}
            <span className="hidden sm:inline">
              {panelOpen ? en.nodePage.hidePanel : en.nodePage.showPanel}
            </span>
          </Button>
        </div>
      </div>

      {corrupt || newerSchemaVersion !== undefined ? (
        <div
          role="status"
          data-testid="node-page-readonly-banner"
          className="flex items-center gap-2 border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-xs text-foreground sm:px-6"
        >
          <AlertTriangle className="size-4 shrink-0 text-destructive" aria-hidden="true" />
          <span>
            {newerSchemaVersion !== undefined
              ? `${en.nodePage.readonlyNewerSchemaPrefix} v${newerSchemaVersion}.`
              : en.nodePage.readonlyCorrupt}
          </span>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1">
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col border-t border-border">
          {canvasSlot}
        </div>

        {panelOpen ? (
          <aside
            id="node-page-side-panel"
            data-testid="node-page-side-panel"
            aria-label={en.nodePage.sidePanelTitle}
            className="flex w-76 shrink-0 flex-col border-t border-l border-border px-4 py-3"
          >
            <div
              role="tablist"
              aria-label={en.nodePage.sidePanelTitle}
              className="relative grid shrink-0 auto-cols-fr grid-flow-col rounded-sm bg-secondary p-0.5"
            >
              <SegmentedMarker
                index={PANEL_TABS.findIndex((tab) => tab.id === activeTab)}
                count={PANEL_TABS.length}
              />
              {PANEL_TABS.map((tab) => {
                const selected = activeTab === tab.id
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    id={`node-page-tab-${tab.id}`}
                    aria-selected={selected}
                    aria-controls={`node-page-tabpanel-${tab.id}`}
                    onClick={() => setActiveTab(tab.id)}
                    className={cn(
                      'relative h-7 rounded-[6px] text-[13px] font-medium transition-colors duration-100',
                      selected ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {tab.label}
                  </button>
                )
              })}
            </div>

            <div
              role="tabpanel"
              id={`node-page-tabpanel-${activeTab}`}
              aria-labelledby={`node-page-tab-${activeTab}`}
              data-testid={`node-page-tab-panel-${activeTab}`}
              className="mt-4 flex min-h-0 flex-1 flex-col text-[13px] text-muted-foreground"
            >
              {activeTab === 'links' ? (
                <LinksTab
                  key={view.nodeId}
                  tree={tree}
                  nodeId={view.nodeId}
                  homeTitle={homeTitle}
                  links={nodeRecord?.meta.links ?? []}
                  backlinks={backlinks}
                  onAddLink={actions.addLink}
                  onRemoveLink={actions.removeLink}
                />
              ) : activeTab === 'children' ? (
                <ChildrenTab key={view.nodeId} nodes={childNodes} onAddChild={actions.addChild} />
              ) : (
                <InfoTab
                  key={view.nodeId}
                  nodeId={view.nodeId}
                  node={nodeRecord}
                  canvasUpdatedAt={canvasUpdatedAt}
                />
              )}
            </div>
          </aside>
        ) : null}
      </div>
    </section>
  )
}
