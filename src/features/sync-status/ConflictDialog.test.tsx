import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { createUnavailableStorageAdapter, createWorkspaceStore } from '@/app/store'
import { SyncContext } from '@/app/sync/sync-context'
import { createInertSyncStore, type SyncState } from '@/app/sync/sync-store'
import { WorkspaceStoreContext } from '@/app/workspace-context'
import type { MergeConflict } from '@/domain/merge'
import type { CanvasElement } from '@/domain/schema'
import { ConflictDialog } from '@/features/sync-status/ConflictDialog'

const element = (w: number) => ({ type: 'text', w }) as CanvasElement
const N1 = '01KZ0000000000000000000001'
const N2 = '01KZ0000000000000000000002'
const CONFLICTS: MergeConflict[] = [
  {
    id: 'a',
    nodeId: '__root__',
    kind: 'element',
    elementId: 'e_aaaaaaaa',
    fields: ['content'],
    mine: element(1),
    theirs: element(2),
  },
  {
    id: 'b',
    nodeId: '__root__',
    kind: 'element',
    elementId: 'e_bbbbbbbb',
    fields: ['content'],
    mine: null,
    theirs: element(3),
  },
  { id: 'c', nodeId: N1, kind: 'field', field: 'tags', mine: ['heap'], theirs: [] },
  {
    id: 'd',
    nodeId: N1,
    kind: 'location',
    mine: { parentId: null },
    theirs: { parentId: N2 },
  } as MergeConflict,
  { id: 'e', nodeId: N2, kind: 'deleted-here' } as MergeConflict,
]

function setup(result: Awaited<ReturnType<SyncState['resolveConflicts']>> = { ok: true }) {
  const sync = createInertSyncStore()
  const resolveConflicts = vi.fn<SyncState['resolveConflicts']>(async () => result)
  sync.setState({ conflicts: CONFLICTS, resolveConflicts })
  const onClose = vi.fn()
  render(
    <WorkspaceStoreContext
      value={createWorkspaceStore({ storage: createUnavailableStorageAdapter('test') })}
    >
      <SyncContext value={sync}>
        <ConflictDialog
          onClose={onClose}
          renderElement={(_, shown) => <span>{`preview ${shown.w}`}</span>}
        />
      </SyncContext>
    </WorkspaceStoreContext>,
  )
  const chosen = () =>
    resolveConflicts.mock.calls.at(-1)![0].map(({ conflict, choice }) => `${conflict.id}:${choice}`)
  return { user: userEvent.setup(), resolveConflicts, onClose, chosen }
}

describe('ConflictDialog [FR-CNF-02, FR-CNF-04]', () => {
  it('shows both versions per note and offers only choices that make sense', () => {
    setup()
    const items = screen.getAllByTestId('conflict-item')
    expect(items).toHaveLength(5)
    const radios = (index: number) =>
      within(items[index]!)
        .getAllByRole('radio')
        .map((radio) => radio.closest('label')!.textContent)
    expect(items[0]).toHaveTextContent('preview 1')
    expect(items[0]).toHaveTextContent('preview 2')
    expect(radios(0)).toEqual(['Keep mine', "Keep GitHub's", 'Keep both'])
    expect(items[1]).toHaveTextContent('Deleted')
    expect(radios(1)).toEqual(['Keep mine', "Keep GitHub's"])
    expect(items[2]).toHaveTextContent('heap')
    expect(items[2]).toHaveTextContent('None')
    expect(items[3]).toHaveTextContent('Top level')
    expect(radios(4)).toEqual(['Delete note', 'Keep note'])
  })

  it('applies single decisions and stays open for the rest', async () => {
    const { user, chosen, onClose } = setup()
    expect(screen.getByRole('button', { name: /^Apply/ })).toBeDisabled()
    await user.click(screen.getByRole('radio', { name: 'Keep both' }))
    await user.click(screen.getByRole('radio', { name: 'Delete note' }))
    await user.click(screen.getByRole('button', { name: 'Apply 2 decisions' }))
    expect(chosen()).toEqual(['a:both', 'e:mine'])
    expect(onClose).not.toHaveBeenCalled()
  })

  it('never deletes a note through a choice for all', async () => {
    const { user, chosen, onClose } = setup()
    await user.click(screen.getByRole('button', { name: 'Keep mine' }))
    await user.click(screen.getByRole('button', { name: 'Apply 5 decisions' }))
    expect(chosen()).toEqual(['a:mine', 'b:mine', 'c:mine', 'd:mine', 'e:theirs'])
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('uses "mine" where "both" is impossible, and reports a failure', async () => {
    const { user, chosen, onClose } = setup({ ok: false, message: 'Could not save.' })
    await user.click(screen.getByRole('button', { name: 'Keep both' }))
    await user.click(screen.getByRole('button', { name: 'Apply 5 decisions' }))
    expect(chosen()).toEqual(['a:both', 'b:mine', 'c:mine', 'd:mine', 'e:theirs'])
    expect(screen.getByRole('alert')).toHaveTextContent('Could not save.')
    expect(onClose).not.toHaveBeenCalled()
  })
})
