import { ExternalLink } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useSync } from '@/app/sync/sync-context'
import { parseRepoInput, type LocalNotesQuestion, type RepoReady } from '@/app/sync/sync-store'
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

const TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new'

const INPUT_CLASS =
  'mt-1.5 h-9 w-full rounded-sm border border-input bg-background px-2.5 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50'

export interface ConnectDialogProps {
  readonly onClose: () => void
  /** Import progress, shown after connecting. */
  readonly progress: ReactNode
}

type Step =
  | { readonly name: 'form' }
  | {
      readonly name: 'confirm'
      readonly owner: string
      readonly repo: string
      readonly check: RepoReady
      readonly local: LocalNotesQuestion
    }
  | { readonly name: 'connected' }

/** Repository form, checks, and the questions before the first sync (`FR-ONB-02`..`FR-ONB-08`). */
export function ConnectDialog({ onClose, progress }: ConnectDialogProps) {
  const connection = useSync((s) => s.connection)
  const checkConnection = useSync((s) => s.checkConnection)
  const connect = useSync((s) => s.connect)
  const running = useSync((s) => s.running !== null)
  const importing = useSync((s) => s.importing)

  const [step, setStep] = useState<Step>({ name: 'form' })
  const [repoText, setRepoText] = useState(
    connection ? `${connection.owner}/${connection.repo}` : '',
  )
  const [branch, setBranch] = useState(connection?.branch ?? '')
  const [token, setToken] = useState('')
  const [localNotes, setLocalNotes] = useState<'add' | 'remove'>('add')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  useEffect(() => () => abortRef.current?.abort(), [])

  const finish = async (target: Extract<Step, { name: 'confirm' }>, notes: 'add' | 'remove') => {
    setBusy(true)
    setError(null)
    const result = await connect({
      owner: target.owner,
      repo: target.repo,
      branch: target.check.branch,
      token: token.trim(),
      initialize: target.check.status !== 'ready',
      localNotes: notes,
    })
    setBusy(false)
    if (result.ok) {
      setToken('')
      setStep({ name: 'connected' })
    } else setError(en.connect.problem[result.problem])
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const repo = parseRepoInput(repoText)
    if (!repo) return setError(en.connect.repoInvalid)
    if (token.trim() === '') return setError(en.connect.tokenMissing)
    setBusy(true)
    setError(null)
    const abort = new AbortController()
    abortRef.current = abort
    try {
      const { check, local } = await checkConnection(
        { ...repo, branch, token: token.trim() },
        abort.signal,
      )
      if (abort.signal.aborted) return
      if (check.status === 'problem') return setError(en.connect.problem[check.problem])
      const next = { name: 'confirm', ...repo, check, local } as const
      const mustRemove = !local.sameRepo && !local.complete
      const notes = local.demo || mustRemove ? 'remove' : 'add'
      setLocalNotes(notes)
      const nothingToAsk = check.status === 'ready' && (local.nodes === 0 || local.sameRepo)
      if (nothingToAsk) await finish(next, notes)
      else setStep(next)
    } catch {
      if (!abort.signal.aborted) setError(en.connect.problem.unknown)
    } finally {
      setBusy(false)
    }
  }

  const errorLine = error ? (
    <p role="alert" data-testid="connect-error" className="text-xs text-destructive">
      {error}
    </p>
  ) : null

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent
        data-testid="connect-dialog"
        className="max-h-[90vh] w-[min(94vw,30rem)] overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle>{en.connect.title}</DialogTitle>
          <DialogDescription>
            {step.name === 'confirm' ? `${step.owner}/${step.repo}` : en.connect.description}
          </DialogDescription>
        </DialogHeader>

        {step.name === 'form' ? (
          <form onSubmit={(event) => void submit(event)} className="mt-4 space-y-3.5" noValidate>
            <label className="block space-y-1.5 text-xs font-medium">
              {en.connect.repo}
              <input
                autoFocus={!connection}
                value={repoText}
                onChange={(event) => setRepoText(event.target.value)}
                placeholder={en.connect.repoPlaceholder}
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
                className={INPUT_CLASS}
              />
            </label>
            <label className="block space-y-1.5 text-xs font-medium">
              {en.connect.branch}
              <input
                value={branch}
                onChange={(event) => setBranch(event.target.value)}
                placeholder={en.connect.branchPlaceholder}
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
                className={INPUT_CLASS}
              />
            </label>
            <label className="block space-y-1.5 text-xs font-medium">
              {en.connect.token}
              <input
                autoFocus={connection !== null}
                type="password"
                value={token}
                onChange={(event) => setToken(event.target.value)}
                autoComplete="off"
                spellCheck={false}
                className={INPUT_CLASS}
              />
              <span className="block font-normal text-muted-foreground">
                {en.connect.tokenStorage}
              </span>
            </label>
            <details className="rounded-sm border border-border px-3 py-2 text-xs">
              <summary className="cursor-pointer font-medium">{en.connect.tokenHelpTitle}</summary>
              <ol className="mt-2 list-decimal space-y-1 pl-4 text-muted-foreground">
                {en.connect.tokenHelp.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ol>
              <a
                href={TOKEN_URL}
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline"
              >
                {en.connect.tokenLink}
                <ExternalLink className="size-3" aria-hidden="true" />
              </a>
            </details>
            {errorLine}
            <DialogFooter>
              <Button type="button" size="sm" variant="ghost" onClick={onClose}>
                {en.connect.cancel}
              </Button>
              <Button type="submit" size="sm" disabled={busy}>
                {busy ? en.connect.checking : en.connect.check}
              </Button>
            </DialogFooter>
          </form>
        ) : null}

        {step.name === 'confirm' ? (
          <div className="mt-4 space-y-4 text-sm">
            <p>
              {step.check.status === 'empty'
                ? en.connect.emptyRepo
                : step.check.status === 'foreign'
                  ? en.connect.foreignRepo
                  : en.connect.readyRepo}
            </p>
            {step.local.nodes > 0 && !step.local.sameRepo ? (
              <fieldset className="space-y-2">
                <legend className="mb-1.5 text-sm font-medium">{en.connect.localTitle}</legend>
                <p className="text-xs text-muted-foreground">
                  {en.connect.localNotes(step.local.nodes)}.{' '}
                  {step.local.demo ? en.connect.demoNotes : null}{' '}
                  {step.local.complete ? null : en.connect.incomplete}
                </p>
                {(['add', 'remove'] as const).map((choice) => (
                  <label key={choice} className="flex items-center gap-2 text-sm">
                    <input
                      type="radio"
                      name="local-notes"
                      checked={localNotes === choice}
                      disabled={choice === 'add' && !step.local.complete}
                      onChange={() => setLocalNotes(choice)}
                      className="accent-(--accent)"
                    />
                    {choice === 'add' ? en.connect.addLocal : en.connect.removeLocal}
                  </label>
                ))}
                {localNotes === 'remove' && !step.local.demo && step.local.pending > 0 ? (
                  <p role="alert" className="text-xs text-(--warning)">
                    {en.connect.removeWarning(step.local.pending)}
                  </p>
                ) : null}
              </fieldset>
            ) : null}
            {errorLine}
            <DialogFooter>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setError(null)
                  setStep({ name: 'form' })
                }}
              >
                {en.connect.back}
              </Button>
              <Button size="sm" disabled={busy} onClick={() => void finish(step, localNotes)}>
                {busy
                  ? en.connect.connecting
                  : step.check.status === 'ready'
                    ? en.connect.connect
                    : en.connect.initialize}
              </Button>
            </DialogFooter>
          </div>
        ) : null}

        {step.name === 'connected' ? (
          <div className="mt-4 space-y-4 text-sm">
            <p role="status">{running && importing ? null : en.connect.connected}</p>
            {progress}
            <DialogFooter>
              <Button size="sm" onClick={onClose}>
                {running ? en.connect.background : en.connect.done}
              </Button>
            </DialogFooter>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
