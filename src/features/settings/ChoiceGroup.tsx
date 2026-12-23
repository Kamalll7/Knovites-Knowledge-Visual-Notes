import type { LucideIcon } from 'lucide-react'
import { useId } from 'react'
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
    <fieldset className="mt-4">
      <legend className="mb-1.5 text-xs font-medium text-muted-foreground">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(({ value: option, label: text, icon: Icon }) => (
          <label
            key={option}
            className={cn(
              'relative inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring',
              option === value
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-background text-foreground hover:bg-muted',
            )}
          >
            <input
              type="radio"
              name={name}
              value={option}
              checked={option === value}
              onChange={() => onChange(option)}
              className="absolute inset-0 cursor-pointer appearance-none rounded-md outline-none"
            />
            <Icon className="size-4" aria-hidden="true" />
            {text}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
