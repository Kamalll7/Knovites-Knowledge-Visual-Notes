import { Download } from 'lucide-react'
import { useExportZip } from '@/app/export/useExportZip'
import { useSync } from '@/app/sync/sync-context'
import { useWorkspaceStore } from '@/app/workspace-context'
import { SettingsCard } from '@/features/settings/SettingsCard'
import { en } from '@/i18n/en'
import { Button } from '@/ui/components/button'

/** Backup of all notes as a zip file (`FR-EXP-01`). */
export function ExportCard() {
  const exportZip = useExportZip()
  const exporting = useSync((s) => s.exporting)
  const ready = useSync((s) => s.ready)
  const broken = useWorkspaceStore((s) => s.storageError !== null)

  return (
    <SettingsCard title={en.settings.exportTitle} description={en.settings.exportBody}>
      <div className="mt-4 flex items-center gap-3">
        <Button
          size="sm"
          variant="outline"
          disabled={!ready || broken || exporting !== null}
          onClick={() => void exportZip()}
        >
          <Download className="size-4" aria-hidden="true" />
          {en.settings.exportButton}
        </Button>
        <span role="status" className="text-xs text-muted-foreground tabular-nums">
          {exporting ? en.exportZip.progress(exporting.done, exporting.total) : null}
        </span>
      </div>
    </SettingsCard>
  )
}
