import { Link2Off, Plus, Search, X } from 'lucide-react'
import { useId, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useNodeSearch } from '@/app/search/search-context'
import { getPageRouteForNode } from '@/app/store'
import type { NodeLink } from '@/domain/schema'
import { ancestorTitles, isVirtualRootId, type Backlink, type TreeState } from '@/domain/tree'
import {
  LINK_LABEL_MAX,
  NODE_LINKS_MAX,
  type NodePageActions,
} from '@/features/page/node-page-actions'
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
import { useReturnFocus } from '@/ui/lib/use-return-focus'
import { cn } from '@/ui/lib/utils'

const FIELD_CLASS =
  'h-8 w-full rounded-md border border-input bg-background px-2 text-[13px] text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50'

/** Rows offered before anything is typed. */
const UNFILTERED_LIMIT = 50

const titleOf = (tree: TreeState, id: string) => {
  const node = tree.nodes[id]
  return node ? node.meta.title || node.slug : ''
}
const pathOf = (tree: TreeState, id: string, homeTitle: string) =>
  [homeTitle, ...ancestorTitles(tree, id)].join(' / ')

function AddLinkForm({
  tree,
  nodeId,
  homeTitle,
  linkedIds,
  onAddLink,
  onDone,
}: {
  readonly tree: TreeState
  readonly nodeId: string
  readonly homeTitle: string
  readonly linkedIds: ReadonlySet<string>
  readonly onAddLink: NodePageActions['addLink']
  readonly onDone: () => void
}) {
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [label, setLabel] = useState('')
  const [error, setError] = useState<string | null>(null)
  const radioName = useId()
  const { hits, pending } = useNodeSearch(query)

  const candidates = query.trim() ? hits.map((hit) => hit.id) : Object.keys(tree.nodes)
  const options = candidates
    .filter((id) => {
      const node = tree.nodes[id]
      // Unreadable nodes have no stable ID to point at.
      return node && !node.corrupt && id !== nodeId && !linkedIds.has(id)
    })
    .slice(0, UNFILTERED_LIMIT)
  const selected = selectedId !== null && options.includes(selectedId) ? selectedId : null

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (selected === null) return
    const result = await onAddLink(selected, label.trim())
    if (result.ok) onDone()
    else setError(result.message)
  }

  return (
    <form onSubmit={(event) => void submit(event)} data-testid="add-link-form">
      <DialogHeader>
        <DialogTitle>{en.nodePage.addLinkTitle}</DialogTitle>
        <DialogDescription>{en.nodePage.addLinkDescription}</DialogDescription>
      </DialogHeader>
      <div className="mt-3 space-y-2.5">
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="text"
            autoFocus
            data-testid="add-link-search"
            aria-label={en.nodePage.linkSearch}
            placeholder={en.nodePage.linkSearch}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              // Enter picks the only sensible candidate instead of submitting without a choice.
              if (event.key !== 'Enter' || selected !== null) return
              event.preventDefault()
              if (!pending && options[0]) setSelectedId(options[0])
            }}
            className={cn(FIELD_CLASS, 'pl-8')}
          />
        </div>
        <div
          role="radiogroup"
          aria-label={en.nodePage.linkTargets}
          className="max-h-56 space-y-0.5 overflow-y-auto rounded-md border border-border bg-background/60 p-1"
        >
          {options.length === 0 ? (
            <p className="px-2 py-4 text-center text-xs text-muted-foreground">
              {pending ? en.search.searching : en.search.noResults}
            </p>
          ) : (
            options.map((id) => (
              <label
                key={id}
                data-testid="add-link-option"
                className={cn(
                  'flex cursor-pointer flex-col rounded px-2 py-1.5 text-xs has-focus-visible:ring-2 has-focus-visible:ring-ring',
                  id === selected
                    ? 'bg-primary/20 ring-1 ring-primary/60'
                    : 'text-foreground hover:bg-muted/70',
                )}
              >
                <input
                  type="radio"
                  name={radioName}
                  className="sr-only"
                  checked={id === selected}
                  onChange={() => {
                    setSelectedId(id)
                    setError(null)
                  }}
                />
                <span className="truncate font-medium text-foreground">{titleOf(tree, id)}</span>
                <span className="truncate text-[11px] text-muted-foreground">
                  {pathOf(tree, id, homeTitle)}
                </span>
              </label>
            ))
          )}
        </div>
        <input
          type="text"
          data-testid="add-link-label"
          aria-label={en.nodePage.linkLabel}
          placeholder={en.nodePage.linkLabel}
          maxLength={LINK_LABEL_MAX}
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          className={FIELD_CLASS}
        />
        {error ? (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        ) : null}
      </div>
      <DialogFooter>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          {en.nodePage.cancel}
        </Button>
        <Button type="submit" size="sm" disabled={selected === null} data-testid="add-link-submit">
          {en.nodePage.addLink}
        </Button>
      </DialogFooter>
    </form>
  )
}

function SectionTitle({ children }: { readonly children: string }) {
  return <h2 className="text-[11px] font-semibold text-foreground">{children}</h2>
}

/** Outgoing links, broken links, and backlinks (`FR-LNK-01` to `FR-LNK-03`). */
export function LinksTab({
  tree,
  nodeId,
  homeTitle,
  links,
  backlinks,
  onAddLink,
  onRemoveLink,
}: {
  readonly tree: TreeState
  readonly nodeId: string
  readonly homeTitle: string
  readonly links: readonly NodeLink[]
  readonly backlinks: readonly Backlink[]
  readonly onAddLink: NodePageActions['addLink'] | undefined
  readonly onRemoveLink: NodePageActions['removeLink'] | undefined
}) {
  const [adding, setAdding] = useState(false)
  const addButtonRef = useRef<HTMLButtonElement>(null)
  useReturnFocus(adding, () => addButtonRef.current?.focus())
  const [error, setError] = useState<string | null>(null)

  const remove = async (link: NodeLink) => {
    const result = await onRemoveLink?.(link)
    setError(result && !result.ok ? result.message : null)
  }

  return (
    <div className="-mx-1.5 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-1.5">
      {isVirtualRootId(nodeId) ? (
        <p>{en.nodePage.homeNoLinks}</p>
      ) : (
        <section className="space-y-1.5">
          <SectionTitle>{en.nodePage.linksOut}</SectionTitle>
          {links.length === 0 ? <p>{en.nodePage.linksEmpty}</p> : null}
          <ul data-testid="node-page-links" className="-mx-1.5">
            {links.map((link) => {
              const broken = !tree.nodes[link.to]
              const title = broken ? en.nodePage.brokenLink : titleOf(tree, link.to)
              return (
                <li
                  key={`${link.to}:${link.label ?? ''}`}
                  data-testid={broken ? 'node-page-link-broken' : 'node-page-link'}
                  className="group flex items-center rounded-md pr-1 hover:bg-muted"
                >
                  {broken ? (
                    <span
                      title={link.to}
                      className="flex min-w-0 flex-1 items-center gap-1.5 px-1.5 py-1.5 text-muted-foreground"
                    >
                      <Link2Off className="size-3.5 shrink-0" aria-hidden="true" />
                      <span className="min-w-0">
                        <span className="block truncate text-[13px] line-through">{title}</span>
                        <span className="block truncate text-[11px]">{link.label ?? link.to}</span>
                      </span>
                    </span>
                  ) : (
                    <Link
                      to={getPageRouteForNode(link.to)}
                      title={pathOf(tree, link.to, homeTitle)}
                      className="min-w-0 flex-1 px-1.5 py-1.5"
                    >
                      <span className="block truncate text-[13px] text-foreground">{title}</span>
                      {link.label ? (
                        <span className="block truncate text-[11px]">{link.label}</span>
                      ) : null}
                    </Link>
                  )}
                  {onRemoveLink ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={en.nodePage.removeLink(title)}
                      onClick={() => void remove(link)}
                    >
                      <X aria-hidden="true" />
                    </Button>
                  ) : null}
                </li>
              )
            })}
          </ul>
          {error ? (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          ) : null}
          {onAddLink ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              ref={addButtonRef}
              data-testid="node-page-add-link"
              disabled={links.length >= NODE_LINKS_MAX}
              onClick={() => setAdding(true)}
            >
              <Plus aria-hidden="true" />
              <span>{en.nodePage.addLink}</span>
            </Button>
          ) : null}
        </section>
      )}

      <section className="space-y-1.5">
        <SectionTitle>{en.nodePage.backlinks(backlinks.length)}</SectionTitle>
        {backlinks.length === 0 ? <p>{en.nodePage.backlinksEmpty}</p> : null}
        <ul data-testid="node-page-backlinks" className="-mx-1.5">
          {backlinks.map(({ sourceId, label }) => (
            <li key={sourceId}>
              <Link
                to={getPageRouteForNode(sourceId)}
                title={isVirtualRootId(sourceId) ? homeTitle : pathOf(tree, sourceId, homeTitle)}
                className="block rounded-md px-1.5 py-1.5 hover:bg-muted"
              >
                <span className="block truncate text-[13px] text-foreground">
                  {isVirtualRootId(sourceId) ? homeTitle : titleOf(tree, sourceId)}
                </span>
                {label ? <span className="block truncate text-[11px]">{label}</span> : null}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {onAddLink && adding ? (
        <Dialog open onOpenChange={setAdding}>
          <DialogContent
            data-testid="add-link-dialog"
            onCloseAutoFocus={(event) => event.preventDefault()}
          >
            <AddLinkForm
              tree={tree}
              nodeId={nodeId}
              homeTitle={homeTitle}
              linkedIds={new Set(links.map((link) => link.to))}
              onAddLink={onAddLink}
              onDone={() => setAdding(false)}
            />
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  )
}
