import { useState } from 'react'
import { useSync } from '@/app/sync/sync-context'
import { useWorkspaceStore } from '@/app/workspace-context'
import { ResetDialog } from '@/features/settings/ResetDialog'
import { SettingsCard } from '@/features/settings/SettingsCard'
import { en } from '@/i18n/en'
import { Button } from '@/ui/components/button'

/** Danger zone (`FR-SET-02`). */
export function ResetCard() {
  const readOnly = useWorkspaceStore((s) => s.isReadOnlyTab)
  const ready = useSync((s) => s.ready)
  const [open, setOpen] = useState(false)
  return (
    <SettingsCard danger title={en.settings.resetTitle} description={en.settings.resetBody}>
      <Button
        size="sm"
        variant="destructive"
        className="mt-4"
        disabled={!ready || readOnly}
        onClick={() => setOpen(true)}
      >
        {en.settings.resetButton}
      </Button>
      {open ? <ResetDialog onClose={() => setOpen(false)} /> : null}
    </SettingsCard>
  )
}
