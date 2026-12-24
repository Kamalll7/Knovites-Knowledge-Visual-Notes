import { Home } from 'lucide-react'
import { VIRTUAL_ROOT_ID, type TreeState } from '@/domain/tree'
import type { BreadcrumbItem } from '@/features/map/map-breadcrumb'
import { en } from '@/i18n/en'
import { NodeChip } from '@/ui/components/node-chip'
import { TrailSeparator } from '@/ui/components/trail-separator'
import { branchColorOf } from '@/ui/lib/branch-color'

export interface MapBreadcrumbProps {
  readonly tree: TreeState
  readonly items: readonly BreadcrumbItem[]
  readonly onSelectNode: (nodeId: string) => void
}

/** Way from Home to the focused node, in the top bar (`FR-MAP-07`, `FR-MAP-11`). */
export function MapBreadcrumb({ tree, items, onSelectNode }: MapBreadcrumbProps) {
  return (
    <nav
      aria-label={en.map.breadcrumb}
      data-testid="map-breadcrumb"
      className="min-w-max flex-1 sm:min-w-0"
    >
      <ol className="flex min-w-0 flex-wrap items-center">
        {items.map((item, index) => {
          const color = branchColorOf(tree, item.id)
          return (
            <li key={item.id} className="flex min-w-0 items-center">
              {index > 0 ? <TrailSeparator color={color} /> : null}
              <button
                type="button"
                title={item.title}
                aria-current={item.isCurrent ? 'location' : undefined}
                data-testid="map-breadcrumb-item"
                data-node-id={item.id}
                onClick={() => onSelectNode(item.id)}
                className="inline-flex min-w-0 items-center rounded-full transition-opacity duration-100 outline-none hover:opacity-80 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                {item.id === VIRTUAL_ROOT_ID ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-2.5 py-0.5 text-[13px] font-semibold text-foreground">
                    <Home className="size-3.5" aria-hidden="true" />
                    {item.title}
                  </span>
                ) : (
                  <NodeChip title={item.title} color={color} quiet={!item.isCurrent} />
                )}
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
