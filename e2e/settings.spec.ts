import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import { FakeGitHub } from '../src/testing/fake-github/index'
import { VIEWPORT, capture as captureTo } from './canvas-helpers'
import { META_FILE, canvasFile, connectToNotes, nodeFile, serveFakeGitHub } from './sync-helpers'

const SCREENS_DIR = process.env.KNOVITES_SCREENS_DIR || 'test-results/settings-screens'
const capture = (page: Page, filename: string) => captureTo(page, SCREENS_DIR, filename)

const PWN = '01KZ0000000000000000000001'
const HEAP = '01KZ0000000000000000000002'
const IMAGE = 'pwn/assets/3fa9c1d2e4b5a671.png'
const NOTES = {
  ...META_FILE,
  'README.md': '# Mine\n',
  'pwn/node.json': nodeFile(PWN, 'PWN'),
  'pwn/canvas.json': canvasFile({ e_aaaaaaaa: { text: 'Original text ✓' } }),
  'pwn/exploit.py': 'print("hi")\n',
  [IMAGE]: new Uint8Array([137, 80, 78, 71, 0, 255]),
  'pwn/heap/node.json': nodeFile(HEAP, 'Heap'),
}

const status = (page: Page) => page.getByTestId('sync-indicator')

async function readZip(page: Page, start: () => Promise<void>) {
  const [download] = await Promise.all([page.waitForEvent('download'), start()])
  return {
    name: download.suggestedFilename(),
    files: unzipSync(new Uint8Array(readFileSync(await download.path()))),
  }
}

let errors: string[]
let github: FakeGitHub
test.beforeEach(async ({ page }) => {
  errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize(VIEWPORT)
  github = new FakeGitHub()
  await serveFakeGitHub(page, github)
})
test.afterEach(() => {
  expect(errors).toEqual([])
})

test('E12: the exported zip has the same files as the repository [FR-EXP-01]', async ({ page }) => {
  await github.commitFiles(NOTES)
  await connectToNotes(page, github)
  await expect(status(page)).toHaveAttribute('data-status', 'synced')
  await page.getByRole('link', { name: 'Settings' }).click()

  const { name, files } = await readZip(page, () =>
    page.getByRole('button', { name: 'Export zip' }).click(),
  )
  expect(name).toMatch(new RegExp(`^${github.repo}-\\d{4}-\\d{2}-\\d{2}\\.zip$`))
  expect(Object.keys(files).sort()).toEqual(Object.keys(github.files()).sort())
  for (const [path, bytes] of Object.entries(files)) {
    expect(Buffer.from(bytes), path).toEqual(Buffer.from(github.fileBytes(path)!))
  }
  await expect(page.getByText('Exported 7 files', { exact: true })).toBeVisible()
  await capture(page, 'settings-connected.png')

  // From the palette, without GitHub: the user is told that the copy has a gap.
  github.addFault({ path: /blobs/, times: 50, respond: 'network-error' })
  await page.keyboard.press('Control+K')
  await page.getByTestId('palette-input').fill('export')
  const partial = await readZip(page, () => page.keyboard.press('Enter'))
  expect(Object.keys(partial.files)).toContain('pwn/canvas.json')
  await expect(page.getByText(/^Exported without \d files?$/)).toBeVisible()
  await capture(page, 'settings-export-gap.png')
})

test('settings: layout, automatic sync, storage, log, and reset [FR-SET-01, 02, 04]', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await github.commitFiles(NOTES)
  await connectToNotes(page, github)
  await expect(status(page)).toHaveAttribute('data-status', 'synced')
  await page.getByRole('link', { name: 'Settings' }).click()

  await page.getByRole('radio', { name: 'Radial' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('radio', { name: 'Horizontal' })).toBeChecked()
  await page.getByLabel('Sync automatically').selectOption('after 5 minutes')
  await page.reload()
  await expect(page.getByRole('radio', { name: 'Horizontal' })).toBeChecked()
  await expect(page.getByLabel('Sync automatically')).toHaveValue('300')
  await expect(page.getByTestId('storage-card')).toContainText('2 notes in this browser')
  await expect(page.getByTestId('storage-card')).toContainText(/\d [KM]?B used of/)

  const log = page.getByTestId('log-card')
  await expect(log).toContainText('Connected: ')
  await log.getByRole('button', { name: 'Copy log' }).click()
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  expect(copied).toContain('info sync_connected')
  expect(copied).not.toContain(github.token)

  const before = github.history().length
  await page.getByRole('button', { name: 'Reset local data' }).click()
  const dialog = page.getByTestId('reset-dialog')
  const confirm = dialog.getByRole('button', { name: 'Reset local data' })
  await dialog.getByRole('textbox').fill('something else')
  await expect(confirm).toBeDisabled()
  await dialog.getByRole('textbox').fill(`${github.owner}/${github.repo}`)
  await capture(page, 'settings-reset.png')
  await confirm.click()

  // The app starts again from the beginning, which takes a while on the dev server.
  await expect(page.getByTestId('map-empty-state')).toBeVisible({ timeout: 15_000 })
  await expect(status(page)).toHaveAttribute('data-status', 'local-only')
  await page.getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByRole('radio', { name: 'Radial' })).toBeChecked()
  await expect(page.getByTestId('log-card')).toContainText('No entries yet')
  await capture(page, 'settings-empty.png')
  expect(github.history()).toHaveLength(before)
  const stored = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('knovites-local')
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error)
    })
    const settings = await new Promise<unknown[]>((resolve) => {
      const all = db.transaction('settings').objectStore('settings').getAll()
      all.onsuccess = () => resolve(all.result)
    })
    db.close()
    return JSON.stringify(settings)
  })
  expect(stored).not.toContain(github.token)
})

test('"?" shows the shortcuts and gives the focus back [FR-SET-03]', async ({ page }) => {
  await github.commitFiles(NOTES)
  await connectToNotes(page, github)
  await page.goto(`/#/n/${PWN}`)
  const search = page.getByTestId('open-search')
  await search.focus()
  await page.keyboard.press('Shift+?')
  const dialog = page.getByTestId('shortcuts-dialog')
  await expect(dialog).toContainText('Bring forward or send backward')
  await capture(page, 'shortcuts.png')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(search).toBeFocused()

  // While writing it is a character.
  await page.getByTestId('canvas-text-node-e_aaaaaaaa').dblclick()
  await page.keyboard.press('Control+End')
  await page.keyboard.type('?')
  await expect(dialog).toBeHidden()
  await expect(page.getByTestId('canvas-text-node-e_aaaaaaaa')).toContainText('✓?')
})
