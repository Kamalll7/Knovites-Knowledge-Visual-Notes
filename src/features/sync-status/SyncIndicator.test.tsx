import { act, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { SyncContext } from '@/app/sync/sync-context'
import { createInertSyncStore, type SyncState } from '@/app/sync/sync-store'
import { SyncIndicator } from '@/features/sync-status/SyncIndicator'

it('pulses once when edits have arrived on GitHub, not after a mere check [T7.3, spec-ui-nfr §8.3]', () => {
  const store = createInertSyncStore()
  store.setState({ connection: { owner: 'me', repo: 'notes', branch: 'main' } })
  render(
    <SyncContext.Provider value={store}>
      <SyncIndicator onClick={() => {}} />
    </SyncContext.Provider>,
  )
  const chip = screen.getByRole('button', { name: 'Synced' })
  const set = (patch: Partial<SyncState>) => act(() => store.setState(patch))
  set({ running: 'pull' })
  set({ running: null })
  expect(chip).not.toHaveClass('sync-pulse')
  set({ pending: [{ path: 'pwn/node.json', change: 'write' }] })
  expect(chip).toHaveAccessibleName(/^Saved locally\s*1$/)
  set({ running: 'sync' })
  set({ pending: [] })
  expect(chip).not.toHaveClass('sync-pulse')
  set({ running: null })
  expect(chip).toHaveClass('sync-pulse')
  set({ running: 'pull' })
  set({ running: null })
  expect(chip).not.toHaveClass('sync-pulse')
})
