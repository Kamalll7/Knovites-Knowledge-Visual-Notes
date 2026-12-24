import { cn } from '@/ui/lib/utils'

/** A switch between a few views. The marker slides, so it is clear what changed. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  readonly label: string
  readonly value: T
  readonly options: ReadonlyArray<{
    readonly value: T
    readonly label: string
    readonly testId?: string
  }>
  readonly onChange: (value: T) => void
}) {
  const index = options.findIndex((option) => option.value === value)
  return (
    <div
      role="group"
      aria-label={label}
      className="relative grid shrink-0 auto-cols-fr grid-flow-col rounded-sm bg-secondary p-0.5"
    >
      <SegmentedMarker index={index} count={options.length} />
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          data-testid={option.testId}
          onClick={() => onChange(option.value)}
          className={cn(
            'relative h-7 rounded-[6px] px-2 text-[13px] sm:px-3 font-medium transition-colors duration-100 outline-none focus-visible:ring-2 focus-visible:ring-ring',
            option.value === value
              ? 'text-foreground'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

/** Sits behind the chosen option of a row with columns of equal width and 2 px padding. */
export function SegmentedMarker({
  index,
  count,
}: {
  readonly index: number
  readonly count: number
}) {
  if (index < 0) return null
  return (
    <span
      aria-hidden="true"
      className="absolute inset-y-0.5 left-0.5 rounded-[6px] bg-(--marker) transition-transform duration-(--duration-ui) ease-(--ease-out)"
      style={{
        width: `calc((100% - 4px) / ${count})`,
        transform: `translateX(${index * 100}%)`,
      }}
    />
  )
}
