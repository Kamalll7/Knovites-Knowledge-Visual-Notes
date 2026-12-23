import { useCallback } from 'react'
import { useSync } from '@/app/sync/sync-context'
import { useToast } from '@/app/toast-context'
import { en } from '@/i18n/en'

function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  // The browser reads the address after the click; a minute is plenty.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

function exportFileName(repo: string | undefined, now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  return `${repo ?? 'knovites'}-${day}.zip`
}

/** Exports all notes, saves the file, and tells how it went (`FR-EXP-01`). */
export function useExportZip(): () => Promise<void> {
  const exportZip = useSync((s) => s.exportZip)
  const repo = useSync((s) => s.connection?.repo)
  const { notify } = useToast()

  return useCallback(async () => {
    try {
      const result = await exportZip()
      if (!result) return
      saveFile(result.blob, exportFileName(repo, new Date()))
      if (result.missing.length === 0) {
        notify({ title: en.exportZip.done(result.files), variant: 'success' })
      } else {
        notify({
          title: en.exportZip.incomplete(result.missing.length),
          description: en.exportZip.incompleteBody,
          variant: 'warning',
          durationMs: 15_000,
        })
      }
    } catch {
      notify({
        title: en.exportZip.failed,
        description: en.exportZip.failedBody,
        variant: 'error',
      })
    }
  }, [exportZip, notify, repo])
}
