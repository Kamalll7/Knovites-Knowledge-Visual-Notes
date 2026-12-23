import { useCallback, useEffect, useState } from 'react'
import { LogList, type LogEntry } from '@/app/LogList'
import { useSync } from '@/app/sync/sync-context'
import { useToast } from '@/app/toast-context'
import { SettingsCard } from '@/features/settings/SettingsCard'
import { en } from '@/i18n/en'
import { Button } from '@/ui/components/button'

/** The local log, to look at or to copy into a bug report (`FR-SET-04`). */
export function LogCard() {
  const loadLog = useSync((s) => s.loadLog)
  const running = useSync((s) => s.running)
  const { notify } = useToast()
  const [entries, setEntries] = useState<readonly LogEntry[]>([])

  const read = useCallback(async () => loadLog().catch(() => []), [loadLog])
  useEffect(() => {
    let cancelled = false
    void read().then((log) => {
      if (!cancelled) setEntries(log)
    })
    return () => {
      cancelled = true
    }
  }, [read, running])

  const copy = async () => {
    const lines = entries.map((entry) =>
      `${entry.timestamp} ${entry.level} ${entry.code} ${entry.message}`.trimEnd(),
    )
    try {
      await navigator.clipboard.writeText(lines.join('\n'))
      notify({ title: en.log.copied, variant: 'success' })
    } catch {
      notify({ title: en.log.copyFailed, variant: 'error' })
    }
  }

  return (
    <SettingsCard data-testid="log-card" title={en.log.title} description={en.settings.logBody}>
      <div className="mt-3">
        <LogList entries={entries} />
      </div>
      {entries.length > 0 ? (
        <Button size="sm" variant="outline" className="mt-3" onClick={() => void copy()}>
          {en.log.copy}
        </Button>
      ) : null}
    </SettingsCard>
  )
}
