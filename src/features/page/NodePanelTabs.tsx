import { Check, Copy, Plus } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { getPageRouteForNode } from '@/app/store'
import type { NodeType } from '@/domain/schema'
import type { TreeNode } from '@/domain/tree'
import {
  NODE_TITLE_MAX,
  NODE_TYPE_OPTIONS,
  STATUS_BADGE_CLASSES,
  type NodePageActions,
} from '@/features/page/node-page-actions'
import { latestTimestamp } from '@/features/page/page-helpers'
import { en } from '@/i18n/en'
import { Button } from '@/ui/components/button'
import { cn } from '@/ui/lib/utils'

const COPIED_RESET_MS = 1500

/** Direct children: open one, or add a new one (`FR-PAGE-01`, `FR-NODE-01`). */
export function ChildrenTab({
  nodes,
  onAddChild,
}: {
  readonly nodes: readonly TreeNode[]
  readonly onAddChild: NodePageActions['addChild'] | undefined
}) {
  const [title, setTitle] = useState('')
  const [type, setType] = useState<NodeType>('concept')
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!onAddChild) return
    const trimmed = title.trim()
    if (trimmed.length === 0) {
      setError(en.nodePage.titleRequired)
      return
    }
    // Emptied before the save finishes so the next child can be typed at once; comes back on failure.
    setTitle('')
    setError(null)
    const result = await onAddChild(trimmed, type)
    if (result.ok) return
    setTitle((current) => current || trimmed)
    setError(result.message)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {nodes.length === 0 ? (
        <p>{en.nodePage.childrenEmpty}</p>
      ) : (
        <ul data-testid="node-page-children" className="-mx-1.5 min-h-0 overflow-y-auto">
          {nodes.map((node) => (
            <li key={node.id}>
              <Link
                to={getPageRouteForNode(node.id)}
                className="flex items-center gap-2 rounded-md px-1.5 py-1.5 text-foreground hover:bg-muted"
              >
                <span className="min-w-0 flex-1 truncate text-[13px]">
                  {node.meta.title || node.slug}
                </span>
                {node.meta.status !== 'none' ? (
                  <span
                    className={cn(
                      'shrink-0 rounded-sm px-1.5 py-0.5 text-[10px] font-medium',
                      STATUS_BADGE_CLASSES[node.meta.status],
                    )}
                  >
                    {en.nodePage.statuses[node.meta.status]}
                  </span>
                ) : null}
                <span className="shrink-0 text-[10px] text-muted-foreground">
                  {en.nodePage.types[node.meta.type]}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {onAddChild ? (
        <form
          data-testid="node-page-add-child"
          onSubmit={(event) => void submit(event)}
          className="space-y-1.5 border-t border-border pt-3"
        >
          <input
            type="text"
            data-testid="node-page-add-child-title"
            aria-label={en.nodePage.childTitleLabel}
            aria-invalid={error !== null}
            maxLength={NODE_TITLE_MAX}
            value={title}
            placeholder={en.nodePage.childTitlePlaceholder}
            onChange={(event) => {
              setTitle(event.target.value)
              setError(null)
            }}
            className="h-8 w-full rounded-md border border-input bg-background px-2 text-[13px] text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50"
          />
          <div className="flex items-center gap-1.5">
            <select
              data-testid="node-page-add-child-type"
              aria-label={en.nodePage.typeLabel}
              value={type}
              onChange={(event) => setType(event.target.value as NodeType)}
              className="h-7 min-w-0 flex-1 rounded-md border border-input bg-background px-1.5 text-xs text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              {NODE_TYPE_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {en.nodePage.types[option]}
                </option>
              ))}
            </select>
            <Button type="submit" size="sm" data-testid="node-page-add-child-submit">
              <Plus aria-hidden="true" />
              <span>{en.nodePage.addChild}</span>
            </Button>
          </div>
          {error ? (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          ) : null}
        </form>
      ) : null}
    </div>
  )
}

const dateFormat = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' })

function Timestamp({ iso }: { readonly iso: string }) {
  const date = new Date(iso)
  return <time dateTime={iso}>{Number.isNaN(date.getTime()) ? iso : dateFormat.format(date)}</time>
}

function CopyIdButton({ id }: { readonly id: string }) {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    },
    [],
  )
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(id)
    } catch {
      return // Clipboard unavailable or denied: the ID stays selectable.
    }
    setCopied(true)
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => setCopied(false), COPIED_RESET_MS)
  }
  const label = copied ? en.nodePage.idCopied : en.nodePage.copyId
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      data-testid="node-page-copy-id"
      data-copied={copied ? 'true' : undefined}
      aria-label={label}
      title={label}
      onClick={() => void copy()}
    >
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
    </Button>
  )
}

/** Created/updated times, ID with a copy button, and the folder path (`FR-PAGE-01`). */
export function InfoTab({
  nodeId,
  node,
  canvasUpdatedAt,
}: {
  readonly nodeId: string
  readonly node: TreeNode | undefined
  /** Latest canvas edit; `node.json` only records changes to the node itself. */
  readonly canvasUpdatedAt: string | null
}) {
  const updatedAt = latestTimestamp([node?.meta.updatedAt, canvasUpdatedAt])
  const rows = [
    [en.nodePage.created, 'node-page-created', node?.meta.createdAt],
    [en.nodePage.updated, 'node-page-updated', updatedAt],
  ] as const
  return (
    <dl className="space-y-3">
      {rows.map(([label, testId, iso]) =>
        iso ? (
          <div key={testId}>
            <dt>{label}</dt>
            <dd data-testid={testId} className="mt-0.5 text-[13px] text-foreground">
              <Timestamp iso={iso} />
            </dd>
          </div>
        ) : null,
      )}
      <div>
        <dt>{en.nodePage.idLabel}</dt>
        <dd className="mt-0.5 flex items-center gap-1 text-foreground">
          <span className="font-mono text-[11px] break-all">{nodeId}</span>
          <CopyIdButton id={nodeId} />
        </dd>
      </div>
      {node ? (
        <div>
          <dt>{en.nodePage.folder}</dt>
          <dd
            data-testid="node-page-path"
            className="mt-0.5 font-mono text-[11px] break-all text-foreground"
          >
            {node.path}
          </dd>
        </div>
      ) : null}
    </dl>
  )
}
