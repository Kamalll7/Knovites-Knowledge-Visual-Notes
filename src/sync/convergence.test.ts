import fc from 'fast-check'
import { expect, it } from 'vitest'
import { listPendingFiles, loadSyncBase, removeConflicts } from '@/storage'
import { FakeGitHub } from '@/testing/fake-github'
import { createSyncDevice, type SyncDevice } from '@/testing/sync-device'

type Step = {
  device: 0 | 1
  kind: 'add' | 'rename' | 'move' | 'delete' | 'write' | 'erase' | 'status' | 'reorder' | 'sync'
  pick: number
  other: number
  choice: 'mine' | 'theirs' | 'both'
}

const step: fc.Arbitrary<Step> = fc.record({
  device: fc.constantFrom(0, 1),
  kind: fc.constantFrom(
    'add',
    'add',
    'rename',
    'move',
    'move',
    'delete',
    'write',
    'write',
    'erase',
    'status',
    'reorder',
    'sync',
    'sync',
  ),
  pick: fc.nat(50),
  other: fc.nat(50),
  choice: fc.constantFrom('mine', 'theirs', 'both'),
})

const RUNS = Number(process.env['KNOVITES_CONVERGENCE_RUNS'] ?? 25)

/** Syncs until nothing is left, answering every conflict. `true`: an answer dropped one version. */
async function settle(device: SyncDevice, choice: Step['choice']): Promise<boolean> {
  let dropped = false
  for (let round = 0; round < 10; round += 1) {
    const result = await device.push()
    if (result.status === 'done') return dropped
    if (result.status === 'undo-pending') await device.state().finalizePendingDelete()
    const { conflicts } = await loadSyncBase(device.db)
    if (conflicts.length > 0 && choice !== 'both') dropped = true
    for (const conflict of conflicts) {
      if (conflict.nodeId in device.state().tree.nodes) {
        await device.state().applyConflictChoice(conflict, choice)
        await device.state().finalizePendingDelete()
      }
      await removeConflicts(device.db, new Set([conflict.id]))
    }
  }
  throw new Error('conflicts never end')
}

async function describeDevice(device: SyncDevice) {
  const nodes = await device.db.nodes.toArray()
  const canvases = await device.db.canvases.toArray()
  return Object.fromEntries([
    ...nodes.map((n) => [`${n.path}/node.json`, n.rawNodeJson]),
    ...canvases.map((c) => [`${c.path}/canvas.json`, c.loaded ? c.rawJson : 'not loaded']),
  ])
}

it('two devices with random edits converge without losing text [T6.10, S4, FR-CNF-03]', async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(step, { minLength: 4, maxLength: 24 }), async (steps) => {
      const github = new FakeGitHub()
      await github.commitFiles({
        'knovites.json': '{"createdAt":"2026-12-01T00:00:00Z","schema":1,"title":"K"}',
        'notes/keep.txt': 'not ours',
      })
      const devices = [await createSyncDevice(github), await createSyncDevice(github)]
      const [first] = devices
      const root = await first!.add('Root')
      await first!.add('Child', 'Root')
      await first!.write(root, 'e_00000000', 'start')
      for (const device of devices) await settle(device, 'mine')

      let written = 0
      /** Texts written and never deliberately removed or replaced by anyone. */
      const alive = new Set<string>()
      for (const { device: index, kind, pick, other, choice } of steps) {
        const device = devices[index]!
        const state = device.state()
        const ids = Object.keys(state.tree.nodes).sort()
        const id = ids[pick % Math.max(1, ids.length)]
        const target = ids[other % Math.max(1, ids.length)]
        if (kind === 'sync') {
          if (await settle(device, choice)) alive.clear()
        } else if (kind === 'add') {
          const parentId = other % 3 === 0 || !id ? null : id
          await state.createNode({ title: `N${pick % 5}`, parentId })
        } else if (!id || !target) continue
        else if (kind === 'rename') await state.renameNode({ nodeId: id, title: `R${other % 5}` })
        else if (kind === 'move') {
          await state.moveNode({ nodeId: id, newParentId: other % 4 === 0 ? null : target })
        } else if (kind === 'reorder') {
          await state.reorderNode({ nodeId: id, direction: other % 2 ? 'earlier' : 'later' })
        } else if (kind === 'status') {
          await state.updateNodeMeta({
            nodeId: id,
            status: other % 2 ? 'learning' : 'mastered',
          })
        } else if (kind === 'delete') {
          if (pick % 2 === 0) continue
          await state.deleteNode(id)
          await state.finalizePendingDelete()
          alive.clear()
        } else if (kind === 'write') {
          written += 1
          await device.write(id, `e_${String(written).padStart(8, '0')}`, `text ${written}`)
          alive.add(`text ${written}`)
        } else {
          const doc = (await state.loadPageCanvas(id)).doc
          const elementId = Object.keys(doc.elements).sort()[0]
          if (!elementId) continue
          await device.write(id, elementId, null)
          alive.clear()
        }
        expect(state.storageError).toBeNull()
      }

      for (let round = 0; round < 3; round += 1) {
        for (const device of devices) await settle(device, 'both')
      }
      for (const device of devices) {
        await device.engine.loadRemainingCanvases(new AbortController().signal, async () => {})
        expect(await listPendingFiles(device.db)).toEqual([])
      }

      const [a, b] = await Promise.all(devices.map(describeDevice))
      expect(a).toEqual(b)
      const files = github.files()
      expect(files['notes/keep.txt']).toBe('not ours')
      delete files['notes/keep.txt']
      delete files['knovites.json']
      expect(files).toEqual(a)
      const everything = Object.values(files).join('\n')
      for (const text of alive) expect(everything).toContain(text)
      // The in-memory tree agrees with storage.
      for (const device of devices) {
        const stored = (await device.db.nodes.toArray()).map((n) => n.path).sort()
        expect(device.paths()).toEqual(stored)
        expect(device.state().issues).toEqual([])
      }
    }),
    { numRuns: RUNS, interruptAfterTimeLimit: 50_000, markInterruptAsFailure: false },
  )
}, 60_000)
