import type { LucideIcon } from 'lucide-react'
import { useId } from 'react'
import { SegmentedMarker } from '@/ui/components/segmented'
import { cn } from '@/ui/lib/utils'

/** One choice of a few. Native radio buttons, so the arrow keys work. */
export function ChoiceGroup<T extends string>({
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
    readonly icon: LucideIcon
  }>
  readonly onChange: (value: T) => void
}) {
  const name = useId()
  return (
    <fieldset className="mt-5">
      <legend className="mb-1.5 text-[13px] text-muted-foreground">{label}</legend>
      <div className="relative inline-grid auto-cols-fr grid-flow-col rounded-sm bg-secondary p-0.5">
        <SegmentedMarker
          index={options.findIndex((option) => option.value === value)}
          count={options.length}
        />
        {options.map(({ value: option, label: text, icon: Icon }) => (
          <label
            key={option}
            className={cn(
              'relative inline-flex h-8 items-center justify-center gap-1.5 rounded-[6px] px-4 text-sm font-medium transition-colors duration-100 has-focus-visible:ring-2 has-focus-visible:ring-ring',
              option === value ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <input
              type="radio"
              name={name}
              value={option}
              checked={option === value}
              onChange={() => onChange(option)}
              className="absolute inset-0 cursor-pointer appearance-none rounded-[6px] outline-none"
            />
            <Icon className="size-4" aria-hidden="true" />
            {text}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
