/** The line between two nodes of a breadcrumb, as on the map. */
export function TrailSeparator({ color }: { readonly color: string | null }) {
  return (
    <span
      aria-hidden="true"
      className="h-0.5 w-3.5 shrink-0 bg-border"
      style={color ? { backgroundColor: color } : undefined}
    />
  )
}
