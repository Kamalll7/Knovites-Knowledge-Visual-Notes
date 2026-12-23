import { useEffect, useState, type FormEvent } from 'react'
import { restartWithoutPreferences } from '@/app/restart'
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

/** What has to be typed when there is no repository name. */
const PHRASE_WITHOUT_REPO = 'knovites'

export function ResetDialog({ onClose }: { readonly onClose: () => void }) {
  const connection = useSync((s) => s.connection)
  const summarizeNotes = useSync((s) => s.summarizeNotes)
  const resetLocalData = useSync((s) => s.resetLocalData)
  const [notes, setNotes] = useState<{ nodes: number; pending: number } | null>(null)
  const [typed, setTyped] = useState('')
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')

  useEffect(() => {
    let cancelled = false
    summarizeNotes().then(
      (summary) => {
        if (!cancelled) setNotes(summary)
      },
      // A broken database is a reason to reset, not an obstacle.
      () => {},
    )
    return () => {
      cancelled = true
    }
  }, [summarizeNotes])

  const phrase = connection ? `${connection.owner}/${connection.repo}` : PHRASE_WITHOUT_REPO
  const matches = typed.trim().toLowerCase() === phrase.toLowerCase()
  const lost = notes === null ? 0 : connection ? notes.pending : notes.nodes

  const confirm = async (event: FormEvent) => {
    event.preventDefault()
    if (!matches || state === 'busy') return
    setState('busy')
    try {
      if (!(await resetLocalData())) throw new Error('Not the writing tab.')
      restartWithoutPreferences()
    } catch {
      setState('failed')
    }
  }

  return (
    <Dialog open onOpenChange={(open) => (open || state === 'busy' ? undefined : onClose())}>
      <DialogContent data-testid="reset-dialog">
        <DialogHeader>
          <DialogTitle>{en.settings.resetDialogTitle}</DialogTitle>
          <DialogDescription>
            {connection ? en.settings.resetConnected : en.settings.resetLocalOnly}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void confirm(event)} className="mt-4 space-y-3 text-sm">
          {lost > 0 ? (
            <p role="alert" className="text-xs text-destructive">
              {connection ? en.settings.resetPending(lost) : en.settings.resetNotes(lost)}
            </p>
          ) : null}
          <label className="block space-y-1.5">
            <span className="block text-xs text-muted-foreground">
              {en.settings.resetConfirm}{' '}
              <span className="font-mono break-all text-foreground select-all">{phrase}</span>
            </span>
            <input
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50"
            />
          </label>
          {state === 'failed' ? (
            <p role="alert" className="text-xs text-destructive">
              {en.settings.resetFailed}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" size="sm" variant="ghost" onClick={onClose}>
              {en.connect.cancel}
            </Button>
            <Button
              type="submit"
              size="sm"
              variant="destructive"
              disabled={!matches || state === 'busy'}
            >
              {en.settings.resetButton}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
