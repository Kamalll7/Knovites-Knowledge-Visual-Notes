import { cn } from '@/ui/lib/utils'

/** Home with three branches: the app's mark, drawn like its map. */
export function BrandMark({ className }: { readonly className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn('block', className)}>
      <g fill="none" strokeLinecap="round" strokeWidth="2.6">
        <path d="M13 17.5C17 15 20 11.5 24 8" stroke="var(--branch-1)" />
        <path d="M13 17.5C18 18 21 19 26 20.5" stroke="var(--branch-3)" />
        <path d="M13 17.5C12 21 11.5 24 11 27" stroke="var(--branch-2)" />
      </g>
      <circle cx="25" cy="7" r="3.4" fill="var(--branch-1)" />
      <circle cx="26.5" cy="20.6" r="2.8" fill="var(--branch-3)" />
      <circle cx="10.8" cy="27.4" r="2.4" fill="var(--branch-2)" />
      <circle cx="11" cy="15" r="7" fill="var(--accent)" />
    </svg>
  )
}
