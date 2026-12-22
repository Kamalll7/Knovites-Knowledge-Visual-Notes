import { useState } from 'react'
import { useSync } from '@/app/sync/sync-context'
import { useSyncUi } from '@/app/sync/sync-ui-context'
import { useToast } from '@/app/toast-context'
import { en } from '@/i18n/en'
import { Button } from '@/ui/components/button'

/** The two ways to begin (`FR-ONB-01`, `FR-ONB-07`). */
export function WelcomeActions() {
  const loadDemo = useSync((s) => s.loadDemo)
  const { openConnect } = useSyncUi()
  const { notify } = useToast()
  const [loading, setLoading] = useState(false)

  const tryLocally = async () => {
    setLoading(true)
    const loaded = await loadDemo().catch(() => false)
    setLoading(false)
    if (!loaded) notify({ title: en.welcome.demoFailed, variant: 'error' })
  }

  return (
    <>
      <Button type="button" onClick={openConnect}>
        {en.welcome.connect}
      </Button>
      <Button
        type="button"
        variant="outline"
        title={en.welcome.demoHint}
        disabled={loading}
        onClick={() => void tryLocally()}
      >
        {en.welcome.demo}
      </Button>
    </>
  )
}
