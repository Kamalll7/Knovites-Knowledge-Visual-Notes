import { useEffect, useState } from 'react'
import { useSync } from '@/app/sync/sync-context'
import { en } from '@/i18n/en'
import { Button } from '@/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/ui/components/dialog'

/** Removes the token, and the notes on this device only when asked (`FR-ONB-06`). */
export function DisconnectDialog({ onClose }: { readonly onClose: () => void }) {
  const summarizeNotes = useSync((s) => s.summarizeNotes)
  const disconnect = useSync((s) => s.disconnect)
  const [notes, setNotes] = useState<{ pending: number; complete: boolean } | null>(null)
  const [remove, setRemove] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    void summarizeNotes().then((summary) => {
      if (!cancelled) setNotes(summary)
    })
    return () => {
      cancelled = true
    }
  }, [summarizeNotes])

  const confirm = async () => {
    setBusy(true)
    await disconnect({ removeNotes: remove })
    onClose()
  }

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent data-testid="disconnect-dialog">
        <DialogHeader>
          <DialogTitle>{en.settings.disconnectTitle}</DialogTitle>
          <DialogDescription>{en.settings.disconnectBody}</DialogDescription>
        </DialogHeader>
        <fieldset className="mt-4 space-y-2 text-sm">
          <legend className="sr-only">{en.settings.disconnectQuestion}</legend>
          {[false, true].map((value) => (
            <label key={String(value)} className="flex items-center gap-2">
              <input
                type="radio"
                name="disconnect-notes"
                checked={remove === value}
                onChange={() => setRemove(value)}
                className="accent-(--accent)"
              />
              {value ? en.settings.disconnectRemove : en.settings.disconnectKeep}
            </label>
          ))}
        </fieldset>
        {notes && remove && notes.pending > 0 ? (
          <p role="alert" className="mt-3 text-xs text-destructive">
            {en.settings.disconnectPending(notes.pending)}
          </p>
        ) : null}
        {notes && !remove && !notes.complete ? (
          <p className="mt-3 text-xs text-muted-foreground">{en.settings.disconnectIncomplete}</p>
        ) : null}
        <DialogFooter>
          <Button size="sm" variant="ghost" onClick={onClose}>
            {en.connect.cancel}
          </Button>
          <Button
            size="sm"
            variant="destructive"
            disabled={busy || notes === null}
            onClick={() => void confirm()}
          >
            {en.settings.disconnect}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
