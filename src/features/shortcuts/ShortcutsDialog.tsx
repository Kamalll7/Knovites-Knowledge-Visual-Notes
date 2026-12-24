import { en } from '@/i18n/en'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/ui/components/dialog'
import { IS_MAC } from '@/ui/lib/platform'

const KEY_NAMES: Record<string, string> = IS_MAC
  ? { Mod: '⌘', Alt: '⌥', Shift: '⇧' }
  : { Mod: 'Ctrl' }

/** All keyboard shortcuts of the app, opened with `?` (`FR-SET-03`). */
export function ShortcutsDialog({ onClose }: { readonly onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent
        data-testid="shortcuts-dialog"
        onCloseAutoFocus={(event) => event.preventDefault()}
        className="flex max-h-[86vh] w-[min(94vw,46rem)] flex-col gap-4"
      >
        <DialogHeader>
          <DialogTitle>{en.shortcuts.title}</DialogTitle>
          <DialogDescription>{en.shortcuts.description}</DialogDescription>
        </DialogHeader>
        <div
          tabIndex={0}
          role="group"
          aria-label={en.shortcuts.title}
          className="-mx-2 min-h-0 gap-x-8 overflow-y-auto px-2 py-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring sm:columns-2"
        >
          {en.shortcuts.groups.map((group) => (
            <section key={group.title} className="mb-5 break-inside-avoid">
              <h3 className="mb-1.5 text-xs font-medium text-muted-foreground">{group.title}</h3>
              <dl className="space-y-1.5 text-[13px]">
                {group.items.map(([keys, label]) => (
                  <div key={label} className="flex items-baseline justify-between gap-4">
                    <dt>{label}</dt>
                    <dd className="flex shrink-0 items-center gap-1">
                      {keys.split(' ').map((key, index) => (
                        <kbd
                          key={index}
                          className="rounded-sm border border-border bg-muted px-1.5 py-0.5 font-sans text-[11px] text-foreground"
                        >
                          {KEY_NAMES[key] ?? key}
                        </kbd>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
