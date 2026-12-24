import { ChevronDown, Pencil, Plus, X } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { TAG_REGEX, type NodeStatus, type NodeType } from '@/domain/schema'
import {
  NODE_STATUS_OPTIONS,
  NODE_TAGS_MAX,
  NODE_TITLE_MAX,
  NODE_TYPE_OPTIONS,
  STATUS_BADGE_CLASSES,
  type NodePageActionResult,
  type NodePageActions,
} from '@/features/page/node-page-actions'
import { en } from '@/i18n/en'
import { cn } from '@/ui/lib/utils'

const INPUT_CLASS =
  'rounded-sm border border-input bg-background text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50'

function FieldError({ children }: { readonly children: ReactNode }) {
  return (
    <span role="alert" className="text-xs text-destructive">
      {children}
    </span>
  )
}

/**
 * Page title, renamed in place (`FR-PAGE-04`): click or `Enter` to edit, `Enter`/blur saves,
 * `Escape` cancels.
 */
export function EditableTitle({
  title,
  onRename,
}: {
  readonly title: string
  readonly onRename: NodePageActions['rename'] | undefined
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const refocusRef = useRef(false)
  const savingRef = useRef(false)
  const editing = draft !== null && onRename !== undefined

  useEffect(() => {
    if (editing || !refocusRef.current) return
    refocusRef.current = false
    buttonRef.current?.focus()
  }, [editing])

  if (!onRename) {
    return (
      <h1 className="min-w-0 truncate text-2xl leading-9 font-bold sm:text-[28px] sm:leading-10 text-foreground">
        {title}
      </h1>
    )
  }

  const close = (refocus: boolean) => {
    refocusRef.current = refocus
    setDraft(null)
    setError(null)
  }

  const commit = async (refocus: boolean) => {
    if (draft === null || savingRef.current) return
    const next = draft.trim()
    if (next === title) return close(refocus)
    if (next.length === 0) {
      // Leaving the field empty is not a rename: keep the old title.
      if (refocus) setError(en.nodePage.titleRequired)
      else close(false)
      return
    }
    savingRef.current = true
    const result = await onRename(next)
    savingRef.current = false
    if (result.ok) close(refocus)
    else setError(result.message)
  }

  if (draft === null) {
    return (
      <h1 className="flex min-w-0 text-2xl leading-9 font-bold sm:text-[28px] sm:leading-10 text-foreground">
        <button
          ref={buttonRef}
          type="button"
          data-testid="node-page-title"
          title={en.nodePage.renameHint}
          onClick={() => setDraft(title)}
          className="group/title -mx-1.5 flex min-w-0 items-center gap-1.5 rounded-sm px-1.5 text-left hover:bg-muted"
        >
          <span className="line-clamp-2 break-words sm:line-clamp-1">{title}</span>
          <Pencil
            className="size-4 shrink-0 text-muted-foreground opacity-0 group-hover/title:opacity-100 group-focus-visible/title:opacity-100"
            aria-hidden="true"
          />
        </button>
      </h1>
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        type="text"
        autoFocus
        data-testid="node-page-title-input"
        aria-label={en.nodePage.titleLabel}
        aria-invalid={error !== null}
        maxLength={NODE_TITLE_MAX}
        value={draft}
        onFocus={(event) => event.target.select()}
        onChange={(event) => {
          setDraft(event.target.value)
          setError(null)
        }}
        onBlur={() => void commit(false)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter') {
            event.preventDefault()
            void commit(true)
          } else if (event.key === 'Escape') {
            event.preventDefault()
            close(true)
          }
        }}
        className={cn(
          INPUT_CLASS,
          '-mx-1.5 h-10 w-[min(36rem,70vw)] px-1.5 text-2xl leading-9 font-bold sm:text-[28px] sm:leading-10',
        )}
      />
      {error ? <FieldError>{error}</FieldError> : null}
    </div>
  )
}

function ChipSelect<T extends string>({
  testId,
  label,
  value,
  options,
  optionLabels,
  className,
  onPick,
}: {
  readonly testId: string
  readonly label: string
  readonly value: T
  readonly options: readonly T[]
  readonly optionLabels: Readonly<Record<T, string>>
  readonly className: string
  readonly onPick: (value: T) => void
}) {
  // A stored value outside the offered list (e.g. type `lab`) stays visible and selected.
  const all = options.includes(value) ? options : [value, ...options]
  return (
    <span className="relative inline-flex items-center">
      <select
        data-testid={testId}
        aria-label={label}
        value={value}
        onChange={(event) => onPick(event.target.value as T)}
        className={cn(
          'h-6 cursor-pointer appearance-none rounded-sm border border-transparent py-0 pr-5 pl-1.5 text-xs font-medium outline-none hover:border-border focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50',
          className,
        )}
      >
        {all.map((option) => (
          <option key={option} value={option} className="bg-card text-foreground">
            {optionLabels[option]}
          </option>
        ))}
      </select>
      <ChevronDown
        className="pointer-events-none absolute right-1 size-3 text-muted-foreground"
        aria-hidden="true"
      />
    </span>
  )
}

/** Type and status pickers (`FR-PAGE-01`, `FR-NODE-06`); plain badges when the page is read-only. */
export function MetaPickers({
  type,
  status,
  onUpdateMeta,
}: {
  readonly type: NodeType
  readonly status: NodeStatus
  readonly onUpdateMeta: NodePageActions['updateMeta'] | undefined
}) {
  const [error, setError] = useState<string | null>(null)
  if (!onUpdateMeta) {
    return (
      <>
        <span className="rounded-sm border border-border bg-secondary px-1.5 py-0.5 text-xs font-medium text-secondary-foreground">
          {en.nodePage.types[type]}
        </span>
        {status !== 'none' ? (
          <span
            className={cn(
              'rounded-sm px-1.5 py-0.5 text-xs font-medium',
              STATUS_BADGE_CLASSES[status],
            )}
          >
            {en.nodePage.statuses[status]}
          </span>
        ) : null}
      </>
    )
  }
  const report = (result: NodePageActionResult) => setError(result.ok ? null : result.message)
  return (
    <>
      <ChipSelect
        testId="node-page-type"
        label={en.nodePage.typeLabel}
        value={type}
        options={NODE_TYPE_OPTIONS}
        optionLabels={en.nodePage.types}
        className="bg-secondary text-secondary-foreground"
        onPick={(next) => void onUpdateMeta({ type: next }).then(report)}
      />
      <ChipSelect
        testId="node-page-status"
        label={en.nodePage.statusLabel}
        value={status}
        options={NODE_STATUS_OPTIONS}
        optionLabels={en.nodePage.statuses}
        className={STATUS_BADGE_CLASSES[status]}
        onPick={(next) => void onUpdateMeta({ status: next }).then(report)}
      />
      {error ? <FieldError>{error}</FieldError> : null}
    </>
  )
}

/** Tag chips with add and remove (`FR-PAGE-01`, `FR-NODE-06`). */
export function TagEditor({
  tags,
  onUpdateMeta,
}: {
  readonly tags: readonly string[]
  readonly onUpdateMeta: NodePageActions['updateMeta'] | undefined
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const addRef = useRef<HTMLButtonElement>(null)
  const refocusRef = useRef(false)

  useEffect(() => {
    if (draft !== null || !refocusRef.current) return
    refocusRef.current = false
    addRef.current?.focus()
  }, [draft])

  const save = async (next: readonly string[]): Promise<boolean> => {
    if (!onUpdateMeta) return false
    const result = await onUpdateMeta({ tags: next })
    setError(result.ok ? null : result.message)
    return result.ok
  }

  /**
   * Adds the draft. The field is left (or emptied) before the save finishes, so the next tag can be
   * typed at once; a rejected tag comes back with its error.
   */
  const commit = async (nextDraft: '' | null) => {
    if (draft === null) return
    const tag = draft.trim().replace(/^#/, '').toLowerCase()
    if (tag.length === 0 || tags.includes(tag)) return setDraft(nextDraft)
    if (!TAG_REGEX.test(tag)) return setError(en.nodePage.tagInvalid)
    if (tags.length >= NODE_TAGS_MAX) return setError(en.nodePage.tagLimit(NODE_TAGS_MAX))
    setDraft(nextDraft)
    if (!(await save([...tags, tag]))) setDraft((current) => (current ? current : tag))
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault()
      void commit('')
    } else if (event.key === 'Escape') {
      event.preventDefault()
      refocusRef.current = true
      setDraft(null)
      setError(null)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      {tags.map((tag) => (
        <span
          key={tag}
          data-testid={`node-page-tag-${tag}`}
          className="inline-flex h-6 items-center gap-0.5 rounded-sm bg-muted px-1.5 text-xs text-muted-foreground"
        >
          <span>#{tag}</span>
          {onUpdateMeta ? (
            <button
              type="button"
              aria-label={en.nodePage.removeTag(tag)}
              onClick={() => {
                void save(tags.filter((t) => t !== tag))
                addRef.current?.focus()
              }}
              className="-mr-0.5 rounded-sm p-0.5 hover:bg-background hover:text-foreground"
            >
              <X className="size-3" aria-hidden="true" />
            </button>
          ) : null}
        </span>
      ))}
      {!onUpdateMeta ? null : draft === null ? (
        <button
          ref={addRef}
          type="button"
          data-testid="node-page-tag-add"
          onClick={() => setDraft('')}
          className="inline-flex h-6 items-center gap-0.5 rounded-sm border border-dashed border-border px-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <Plus className="size-3" aria-hidden="true" />
          <span>{en.nodePage.addTag}</span>
        </button>
      ) : (
        <input
          type="text"
          autoFocus
          data-testid="node-page-tag-input"
          aria-label={en.nodePage.addTag}
          aria-invalid={error !== null}
          maxLength={33}
          value={draft}
          placeholder={en.nodePage.tagPlaceholder}
          onChange={(event) => {
            setDraft(event.target.value)
            setError(null)
          }}
          onBlur={() => void commit(null)}
          onKeyDown={handleKeyDown}
          className={cn(INPUT_CLASS, 'h-6 w-28 px-1.5 text-xs')}
        />
      )}
      {error ? <FieldError>{error}</FieldError> : null}
    </div>
  )
}
