import type { CSSProperties } from 'react'
import { cn } from '@/ui/lib/utils'

/**
 * A node outside the map, in the shape and color it has there. Only nodes are capsules; the
 * controls of the app have corners.
 */
export function NodeChip({
  title,
  color,
  home = false,
  quiet = false,
  className,
}: {
  readonly title: string
  /** CSS color of its branch, or `null` for Home. */
  readonly color: string | null
  readonly home?: boolean
  /** Outline only, for a node on the way to the current one. */
  readonly quiet?: boolean
  readonly className?: string
}) {
  return (
    <span
      title={title}
      style={color ? ({ '--branch': color } as CSSProperties) : undefined}
      className={cn(
        'inline-block max-w-[14rem] truncate rounded-full px-2.5 py-0.5 align-middle text-[13px] font-semibold text-foreground',
        home || color === null
          ? 'bg-secondary'
          : quiet
            ? 'bg-[color-mix(in_srgb,var(--branch)_14%,var(--card))]'
            : 'bg-[color-mix(in_srgb,var(--branch)_26%,var(--card))] shadow-[inset_0_0_0_1.5px_var(--branch)]',
        className,
      )}
    >
      {title}
    </span>
  )
}
