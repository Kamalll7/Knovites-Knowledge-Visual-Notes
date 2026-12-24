import { useId, type ReactNode } from 'react'
import { cn } from '@/ui/lib/utils'

export function SettingsCard({
  title,
  description,
  danger = false,
  children,
  ...props
}: {
  readonly title: string
  readonly description: ReactNode
  readonly danger?: boolean
  readonly children?: ReactNode
  readonly 'data-testid'?: string
}) {
  const id = useId()
  return (
    <section
      {...props}
      aria-labelledby={id}
      className="grid gap-x-10 gap-y-3 border-t border-border py-7 md:grid-cols-[17rem_1fr]"
    >
      <div>
        <h2
          id={id}
          className={cn('text-base font-semibold', danger ? 'text-destructive' : 'text-foreground')}
        >
          {title}
        </h2>
        <p className="mt-1 text-sm break-words text-muted-foreground">{description}</p>
      </div>
      <div className="min-w-0 empty:hidden *:first:mt-0">{children}</div>
    </section>
  )
}
