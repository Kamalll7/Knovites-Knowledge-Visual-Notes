import { useMemo, useState, type ReactNode } from 'react'
import { useSync } from '@/app/sync/sync-context'
import { useWorkspaceStore } from '@/app/workspace-context'
import type { ConflictChoice, MergeConflict } from '@/domain/merge'
import type { CanvasElement } from '@/domain/schema'
import { isVirtualRootId, type TreeState } from '@/domain/tree'
import { en } from '@/i18n/en'
import { Button } from '@/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/ui/components/dialog'
import { cn } from '@/ui/lib/utils'

export interface ConflictDialogProps {
  readonly onClose: () => void
  readonly renderElement: (nodeId: string, element: CanvasElement) => ReactNode
}

/** "Keep both" only makes sense when there are two versions of an element (`FR-CNF-02`). */
function choicesFor(conflict: MergeConflict): readonly ConflictChoice[] {
  return conflict.kind === 'element' && conflict.mine && conflict.theirs
    ? ['mine', 'theirs', 'both']
    : ['mine', 'theirs']
}

function choiceLabel(conflict: MergeConflict, choice: ConflictChoice): string {
  if (conflict.kind === 'deleted-here') {
    return choice === 'mine' ? en.conflicts.deleteNote : en.conflicts.keepNote
  }
  return en.conflicts[choice]
}

function describeValue(tree: TreeState, field: string, value: unknown): string {
  const titleOf = (id: string) => tree.nodes[id]?.meta.title ?? id
  if (field === 'links' && Array.isArray(value)) {
    const links = value as Array<{ to: string; label?: string }>
    return (
      links.map((l) => titleOf(l.to) + (l.label ? ` (${l.label})` : '')).join(', ') ||
      en.conflicts.none
    )
  }
  if (Array.isArray(value)) return value.join(', ') || en.conflicts.none
  return value === null || value === '' ? en.conflicts.none : String(value)
}

/** Lists every open question, grouped by note, with both versions side by side (`FR-CNF-02`). */
export function ConflictDialog({ onClose, renderElement }: ConflictDialogProps) {
  const conflicts = useSync((s) => s.conflicts)
  const resolveConflicts = useSync((s) => s.resolveConflicts)
  const tree = useWorkspaceStore((s) => s.tree)
  const homeTitle = useWorkspaceStore((s) => s.rootHome.title)
  const [choices, setChoices] = useState<ReadonlyMap<string, ConflictChoice>>(new Map())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const groups = useMemo(() => {
    const byNode = new Map<string, MergeConflict[]>()
    for (const conflict of conflicts) {
      const list = byNode.get(conflict.nodeId)
      if (list) list.push(conflict)
      else byNode.set(conflict.nodeId, [conflict])
    }
    return [...byNode]
  }, [conflicts])

  const titleOf = (id: string | null) =>
    id === null
      ? en.conflicts.topLevel
      : isVirtualRootId(id)
        ? homeTitle
        : (tree.nodes[id]?.meta.title ?? id)

  const decided = conflicts.flatMap((conflict) => {
    const choice = choices.get(conflict.id)
    return choice ? [{ conflict, choice }] : []
  })

  const chooseAll = (choice: ConflictChoice) =>
    setChoices(
      new Map(
        conflicts.map((conflict) => {
          // "Mine" for a deleted note would delete it. Applied to everything at once, that must not
          // happen by accident, so such notes are kept unless the user picks deletion itself.
          if (conflict.kind === 'deleted-here') return [conflict.id, 'theirs' as const]
          return [conflict.id, choicesFor(conflict).includes(choice) ? choice : 'mine'] as const
        }),
      ),
    )

  const apply = async () => {
    setSaving(true)
    setError(null)
    const result = await resolveConflicts(decided)
    setSaving(false)
    if (!result.ok) setError(result.message)
    else if (decided.length === conflicts.length) onClose()
  }

  const version = (conflict: MergeConflict, side: 'mine' | 'theirs'): ReactNode => {
    if (conflict.kind === 'element') {
      const element = conflict[side]
      return element ? (
        renderElement(conflict.nodeId, element)
      ) : (
        <span className="text-xs text-muted-foreground italic">{en.conflicts.removed}</span>
      )
    }
    if (conflict.kind === 'field') return describeValue(tree, conflict.field, conflict[side])
    if (conflict.kind === 'location') return titleOf(conflict[side].parentId)
    return null
  }

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent
        data-testid="conflict-dialog"
        className="flex max-h-[88vh] w-[min(94vw,44rem)] flex-col"
      >
        <DialogHeader>
          <DialogTitle>{en.conflicts.title}</DialogTitle>
          <DialogDescription>{en.conflicts.description}</DialogDescription>
        </DialogHeader>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {en.conflicts.applyToAll}
          {(['mine', 'theirs', 'both'] as const).map((choice) => (
            <Button key={choice} size="xs" variant="outline" onClick={() => chooseAll(choice)}>
              {en.conflicts[choice]}
            </Button>
          ))}
        </div>

        <div className="mt-3 min-h-0 flex-1 space-y-5 overflow-y-auto pr-1">
          {groups.map(([nodeId, items]) => (
            <section key={nodeId} aria-label={titleOf(nodeId)} className="space-y-2.5">
              <h3 className="text-sm font-medium">{titleOf(nodeId)}</h3>
              {items.map((conflict) => (
                <fieldset
                  key={conflict.id}
                  data-testid="conflict-item"
                  className="rounded-md border border-border p-3"
                >
                  <legend className="px-1 text-xs text-muted-foreground">
                    {conflict.kind === 'field'
                      ? en.conflicts.field[conflict.field]
                      : en.conflicts.kind[conflict.kind]}
                  </legend>
                  {conflict.kind === 'deleted-here' ? null : (
                    <div className="mb-3 grid gap-3 sm:grid-cols-2">
                      {(['mine', 'theirs'] as const).map((side) => (
                        <div key={side} className="min-w-0 space-y-1.5">
                          <p className="text-[11px] font-medium text-muted-foreground">
                            {side === 'mine' ? en.conflicts.myVersion : en.conflicts.theirVersion}
                          </p>
                          <div className="text-sm break-words">{version(conflict, side)}</div>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {choicesFor(conflict).map((choice) => {
                      const selected = choices.get(conflict.id) === choice
                      return (
                        <label
                          key={choice}
                          className={cn(
                            'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium has-focus-visible:ring-2 has-focus-visible:ring-ring',
                            selected
                              ? 'border-primary bg-primary/15'
                              : 'border-border hover:bg-muted',
                          )}
                        >
                          <input
                            type="radio"
                            name={conflict.id}
                            checked={selected}
                            onChange={() =>
                              setChoices((prev) => new Map(prev).set(conflict.id, choice))
                            }
                            className="size-3 accent-(--accent)"
                          />
                          {choiceLabel(conflict, choice)}
                        </label>
                      )
                    })}
                  </div>
                </fieldset>
              ))}
            </section>
          ))}
        </div>

        {error ? (
          <p role="alert" className="mt-3 text-xs text-destructive">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <Button size="sm" variant="ghost" onClick={onClose}>
            {en.conflicts.later}
          </Button>
          <Button size="sm" disabled={decided.length === 0 || saving} onClick={() => void apply()}>
            {en.conflicts.apply(Math.max(1, decided.length))}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
