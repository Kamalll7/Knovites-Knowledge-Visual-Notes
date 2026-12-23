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
      className={cn(
        'rounded-lg border bg-card p-5 shadow-sm',
        danger ? 'border-destructive/40' : 'border-border',
      )}
    >
      <h2 id={id} className="text-base font-medium text-foreground">
        {title}
      </h2>
      <p className="mt-1 text-sm break-words text-muted-foreground">{description}</p>
      {children}
    </section>
  )
}
