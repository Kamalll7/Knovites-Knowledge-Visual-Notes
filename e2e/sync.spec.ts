import { expect, test, type Page } from '@playwright/test'
import { FakeGitHub } from '../src/testing/fake-github/index'
import { VIEWPORT, capture as captureTo } from './canvas-helpers'
import {
  META_FILE,
  canvasFile,
  connectToNotes,
  fillConnectForm,
  nodeFile,
  serveFakeGitHub,
} from './sync-helpers'

const SCREENS_DIR = process.env.KNOVITES_SCREENS_DIR || 'test-results/sync-screens'
const capture = (page: Page, filename: string) => captureTo(page, SCREENS_DIR, filename)

const PWN = '01KZ0000000000000000000001'
const HEAP = '01KZ0000000000000000000002'
const NOTES = {
  ...META_FILE,
  'pwn/node.json': nodeFile(PWN, 'PWN'),
  'pwn/canvas.json': canvasFile({ e_aaaaaaaa: { text: 'Original text' } }),
  'pwn/heap/node.json': nodeFile(HEAP, 'Heap'),
}

const status = (page: Page) => page.getByTestId('sync-indicator')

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

test('E7: connects an empty repository and sends edits as one commit [FR-ONB-01..05, FR-SYNC-03, FR-SYNC-04]', async ({
  page,
}) => {
  await page.goto('/')
  await expect(status(page)).toHaveAttribute('data-status', 'local-only')
  await capture(page, 'sync-welcome.png')
  await page.getByRole('button', { name: 'Connect GitHub', exact: true }).click()

  // Specific messages; nothing is stored before the check succeeds.
  await page.getByLabel('Repository', { exact: true }).fill('not a repo')
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(page.getByTestId('connect-error')).toContainText('owner/name')
  await fillConnectForm(page, github, 'wrong-token')
  await expect(page.getByTestId('connect-error')).toContainText('rejected the token')
  await capture(page, 'sync-connect-error.png')

  await fillConnectForm(page, github)
  await expect(page.getByTestId('connect-dialog')).toContainText('This repository is empty')
  await page.getByRole('button', { name: 'Initialize here' }).click()
  await expect(page.getByRole('status')).toContainText('Connected')
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(status(page)).toHaveAttribute('data-status', 'synced')
  expect(Object.keys(github.files())).toEqual(['knovites.json'])

  await page.getByTestId('create-first-node').click()
  await page.getByTestId('create-first-node-input').fill('PWN')
  await page.getByTestId('create-first-node-input').press('Enter')
  await expect(status(page)).toHaveAttribute('data-status', 'saved-locally')

  await page.keyboard.press('Control+K')
  await page.getByTestId('palette-input').fill('PWN')
  await expect(page.getByTestId('palette-node')).toHaveCount(1)
  await page.keyboard.press('Alt+Enter')
  await page.getByRole('button', { name: 'Add text' }).click()
  await expect(page.getByTestId('canvas-workspace')).toHaveAttribute('data-editing-id', /^e_/)
  await page.keyboard.type('Return addresses')
  // The text is not autosaved yet at this moment; the shortcut must include it anyway.
  const commits = github.history().length
  await page.keyboard.press('Control+S')
  await expect(status(page)).toHaveAttribute('data-status', 'synced')

  expect(github.history()).toHaveLength(commits + 1)
  const files = github.files()
  expect(Object.keys(files).sort()).toEqual(['knovites.json', 'pwn/canvas.json', 'pwn/node.json'])
  expect(JSON.parse(files['pwn/node.json']!)).toMatchObject({ title: 'PWN' })
  expect(files['pwn/canvas.json']).toContain('Return addresses')

  await status(page).click()
  await expect(page.getByTestId('sync-panel')).toContainText('Nothing to send.')
  await expect(page.getByTestId('sync-panel')).toContainText('in commit')
  await capture(page, 'sync-panel.png')
})

test('E8: imports existing notes and shows remote changes without a reload [FR-SYNC-02, FR-SYNC-05, FR-SYNC-08]', async ({
  page,
}) => {
  await github.commitFiles(NOTES)
  await connectToNotes(page, github)
  await expect(page.getByTestId('map-node')).toHaveCount(3)
  await expect(page.getByTestId('map-svg')).toContainText('PWN')
  await expect(status(page)).toHaveAttribute('data-status', 'synced')

  await page.goto(`/#/n/${PWN}`)
  await expect(page.getByTestId('canvas-text-node-e_aaaaaaaa')).toContainText('Original text')
  await page.evaluate(() => Object.assign(window, { stillHere: true }))
  await github.commitFiles({
    'pwn/node.json': nodeFile(PWN, 'Binary exploitation'),
    'pwn/canvas.json': canvasFile({ e_aaaaaaaa: { text: 'Edited elsewhere' } }),
  })
  // The browser fires this when the user comes back to the tab.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.getByTestId('canvas-text-node-e_aaaaaaaa')).toContainText('Edited elsewhere')
  await expect(page.getByRole('heading', { name: 'Binary exploitation' })).toBeVisible()
  await expect(page.getByText('Updated from GitHub', { exact: true }).first()).toBeVisible()
  expect(await page.evaluate(() => 'stillHere' in window)).toBe(true)
  expect(github.history()).toHaveLength(2)
})

test('E9: the same element edited on both sides, Keep both gives two elements [FR-CNF-02]', async ({
  page,
}) => {
  await github.commitFiles(NOTES)
  await connectToNotes(page, github)
  await page.goto(`/#/n/${PWN}`)
  const card = page.getByTestId('canvas-text-node-e_aaaaaaaa')
  await card.dblclick()
  await page.keyboard.press('Control+End')
  await page.keyboard.type(' and my words')
  await page.keyboard.press('Escape')
  await github.commitFiles({
    'pwn/node.json': nodeFile(PWN, 'Exploitation'),
    'pwn/canvas.json': canvasFile({ e_aaaaaaaa: { text: 'Original text, their words' } }),
  })
  await page.keyboard.press('Control+S')
  await expect(status(page)).toHaveAttribute('data-status', 'conflict')
  await page.getByRole('button', { name: 'Review', exact: true }).click()

  const dialog = page.getByTestId('conflict-dialog')
  await expect(dialog.getByTestId('conflict-item')).toHaveCount(1)
  await expect(dialog).toContainText('and my words')
  await expect(dialog).toContainText('their words')
  await capture(page, 'sync-conflict-dark.png')
  await dialog.getByRole('radio', { name: 'Keep both' }).check()
  await dialog.getByRole('button', { name: 'Apply 1 decision' }).click()

  await expect(dialog).toBeHidden()
  await expect(page.locator('[data-testid^="canvas-text-node-"]')).toHaveCount(2)
  await expect(status(page)).toHaveAttribute('data-status', 'synced')
  await capture(page, 'sync-conflict-both.png')
  const sent = JSON.parse(github.files()['pwn/canvas.json']!) as { elements: object }
  expect(Object.keys(sent.elements)).toHaveLength(2)
  expect(github.files()['pwn/canvas.json']).toContain('and my words')
  expect(github.files()['pwn/canvas.json']).toContain('their words')
})

test('E10: edits made offline are sent when the connection returns [FR-SYNC-01, FR-SYNC-04]', async ({
  page,
  context,
}) => {
  await github.commitFiles(NOTES)
  await connectToNotes(page, github)
  await page.goto(`/#/n/${PWN}`)
  const card = page.getByTestId('canvas-text-node-e_aaaaaaaa')
  await expect(card).toBeVisible()
  await expect(status(page)).toHaveAttribute('data-status', 'synced')

  await context.setOffline(true)
  await expect(status(page)).toHaveAttribute('data-status', 'offline')
  await card.dblclick()
  await page.keyboard.press('Control+End')
  await page.keyboard.type(' written on a train')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+S')
  await expect(status(page)).toContainText('1')
  await expect(status(page)).toHaveAttribute('data-status', 'offline')
  await status(page).click()
  await expect(page.getByTestId('sync-pending-files')).toContainText('pwn/canvas.json')
  await capture(page, 'sync-offline-panel.png')
  expect(github.history()).toHaveLength(1)
  await page.keyboard.press('Escape')
  await expect(status(page)).toBeFocused()

  await context.setOffline(false)
  await expect(status(page)).toHaveAttribute('data-status', 'synced')
  expect(github.files()['pwn/canvas.json']).toContain('written on a train')
  expect(github.history()).toHaveLength(2)
})

test('demo notes, removing them when connecting, a stopped import, and disconnecting [FR-ONB-06..08]', async ({
  page,
}) => {
  await github.commitFiles(NOTES)
  await page.goto('/')
  await page.getByRole('button', { name: 'Try locally' }).click()
  await expect(page.getByTestId('map-empty-state')).toBeHidden()
  await capture(page, 'sync-demo.png')

  await page.getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByTestId('connection-card')).toContainText('demo notes')
  await page
    .getByTestId('connection-card')
    .getByRole('button', { name: 'Connect GitHub', exact: true })
    .click()
  await fillConnectForm(page, github)
  await expect(page.getByRole('radio', { name: 'Remove them from this browser' })).toBeChecked()
  await capture(page, 'sync-connect-demo.png')

  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  github.addFault({ path: /blobs/, before: () => held })
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(page.getByTestId('connect-dialog').getByTestId('import-progress')).toBeVisible()
  await capture(page, 'sync-import.png')
  await page.getByTestId('connect-dialog').getByRole('button', { name: 'Stop' }).click()
  release()
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(status(page)).toHaveAttribute('data-status', 'saved-locally')
  await status(page).click()
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByTestId('sync-panel-status')).toHaveText('Synced')
  await page.keyboard.press('Escape')
  expect(github.history()).toHaveLength(1)

  await page.getByTestId('connection-card').getByRole('button', { name: 'Disconnect' }).click()
  await page.getByRole('radio', { name: 'Also remove the notes' }).check()
  await capture(page, 'sync-disconnect.png')
  await page.getByTestId('disconnect-dialog').getByRole('button', { name: 'Disconnect' }).click()
  await expect(status(page)).toHaveAttribute('data-status', 'local-only')
  await page.getByRole('link', { name: 'Map' }).click()
  await expect(page.getByTestId('map-empty-state')).toBeVisible()
})

test('a revoked token stops syncing until a new one is entered; note conflicts in light theme [FR-SYNC-06, FR-CNF-04]', async ({
  page,
}) => {
  await github.commitFiles(NOTES)
  await connectToNotes(page, github)
  await expect(status(page)).toHaveAttribute('data-status', 'synced')
  await page.getByRole('button', { name: 'Switch to light theme' }).click()

  // An edit that is not on GitHub yet.
  await page.goto(`/#/n/${PWN}`)
  await page.getByTestId('node-page-title').click()
  await page.keyboard.type('My title')
  await page.keyboard.press('Enter')
  await expect(status(page)).toHaveAttribute('data-status', 'saved-locally')

  github.token = 'renewed-token'
  await page.keyboard.press('Control+S')
  await expect(status(page)).toHaveAttribute('data-status', 'error')
  await page.getByRole('button', { name: 'Details', exact: true }).click()
  await expect(page.getByTestId('sync-panel')).toContainText('GitHub rejected the token')
  await capture(page, 'sync-error-light.png')

  await github.commitFiles({ 'pwn/node.json': nodeFile(PWN, 'Their title') })
  await page.getByRole('button', { name: 'Enter a new token' }).click()
  await expect(page.getByLabel('Repository', { exact: true })).toHaveValue('owner/notes')
  await page.getByLabel(/^Fine-grained token/).fill('renewed-token')
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(status(page)).toHaveAttribute('data-status', 'conflict')
  await status(page).click()
  await page.getByRole('button', { name: 'Review 1 conflict' }).click()
  await capture(page, 'sync-conflict-light.png')
  await page.getByRole('radio', { name: "Keep GitHub's" }).check()
  await page.getByRole('button', { name: 'Apply 1 decision' }).click()
  await expect(page.getByRole('heading', { name: 'Their title' })).toBeVisible()
  await expect(status(page)).toHaveAttribute('data-status', 'synced')
})
