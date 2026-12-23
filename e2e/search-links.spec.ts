import { expect, test, type Page } from '@playwright/test'
import { VIEWPORT, capture as captureTo } from './canvas-helpers'

const SCREENS_DIR = process.env.KNOVITES_SCREENS_DIR || 'test-results/search-links-screens'
const capture = (page: Page, filename: string) => captureTo(page, SCREENS_DIR, filename)
const palette = (page: Page) => page.getByTestId('command-palette')
const input = (page: Page) => page.getByTestId('palette-input')
const crumbs = (page: Page) => page.getByTestId('map-breadcrumb-item')

function watchErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  return errors
}

/** Creates a node through the palette, under whatever is open or focused. */
async function newNode(page: Page, title: string) {
  await page.keyboard.press('Control+k')
  await input(page).fill('new node')
  await expect(page.getByTestId('palette-command-new-node')).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('palette-new-node-parent')).toBeVisible()
  await page.keyboard.type(title)
  await page.keyboard.press('Enter')
  await expect(palette(page)).toHaveCount(0)
}

async function openFromPalette(page: Page, query: string, keys = 'Enter') {
  await page.keyboard.press('Control+k')
  // No waiting between typing and Enter: that is how people use it.
  await page.keyboard.type(query)
  await page.keyboard.press(keys)
  await expect(palette(page)).toHaveCount(0)
}

const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true })

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize(VIEWPORT)
})

test('E5: find a node by its note text; Enter and Alt+Enter on the map and on a page [T5.1, T5.2, FR-SRC-01, FR-SRC-02, FR-SRC-04]', async ({
  page,
}) => {
  const errors = watchErrors(page)
  await page.goto('/#/n/__root__')
  await expect(page.getByTestId('canvas-workspace')).toBeVisible()
  // From a page, a new node goes under it and opens.
  await newNode(page, 'PWN')
  await expect(heading(page, 'PWN')).toBeVisible()
  await newNode(page, 'Heap')
  await expect(heading(page, 'Heap')).toBeVisible()
  await expect(page.getByTestId('node-page-breadcrumb')).toContainText('PWN')

  await page.getByRole('button', { name: 'Add text' }).first().click()
  await page.keyboard.type('The unsorted bin leaks a libc pointer')
  await page.keyboard.press('Escape')

  // On the map: `/` opens the palette, Enter focuses, and the path lights up.
  await page.getByRole('link', { name: 'Knovites' }).click()
  await expect(crumbs(page)).toHaveText(['Home'])
  await page.keyboard.press('/')
  await page.keyboard.type('libc poi')
  await expect(page.getByTestId('palette-node')).toHaveCount(1)
  await expect(page.getByTestId('palette-snippet')).toContainText('leaks a libc pointer')
  await expect(page.getByTestId('palette-node')).toContainText('Home / PWN')
  await capture(page, 'm5-palette-dark.png')
  await page.keyboard.press('Enter')
  await expect(crumbs(page)).toHaveText(['Home', 'PWN', 'Heap'])
  await expect(page).toHaveURL(/#\/$/)
  await capture(page, 'm5-map-focused-dark.png')

  // From the map, a new node goes under the focused one and gets the focus.
  await newNode(page, 'tcache')
  await expect(crumbs(page)).toHaveText(['Home', 'PWN', 'Heap', 'tcache'])

  // Alt+Enter on the map opens; Enter on a page opens; Alt+Enter on a page goes to the map.
  await openFromPalette(page, 'pwn', 'Alt+Enter')
  await expect(heading(page, 'PWN')).toBeVisible()
  await openFromPalette(page, 'unsorted')
  await expect(heading(page, 'Heap')).toBeVisible()
  await openFromPalette(page, 'pwn', 'Alt+Enter')
  await expect(crumbs(page)).toHaveText(['Home', 'PWN'])
  await openFromPalette(page, 'heap')
  await expect(crumbs(page)).toHaveText(['Home', 'PWN', 'Heap'])

  // The index is rebuilt after a reload.
  await page.reload()
  await expect(page.getByTestId('open-search')).toBeVisible()
  await openFromPalette(page, 'unsorted', 'Alt+Enter')
  await expect(heading(page, 'Heap')).toBeVisible()
  expect(errors).toEqual([])
})

test('palette commands, keyboard use, and focus [T5.2, FR-SRC-02]', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/#/n/__root__')
  await expect(page.getByTestId('canvas-workspace')).toBeVisible()
  await newNode(page, 'PWN')
  await expect(heading(page, 'PWN')).toBeVisible()

  await page.getByTestId('open-search').click()
  await expect(page.getByTestId('palette-list').getByRole('option')).toHaveText([
    'New node',
    'Go to map',
    'Toggle layout',
    'Sync nowGitHub is not connected',
    'Open settings',
    'Toggle theme',
    'Export zip',
    'Keyboard shortcuts',
  ])
  await capture(page, 'm5-palette-commands-dark.png')
  // Unavailable commands are skipped, and the list wraps around.
  for (const id of [
    'go-to-map',
    'toggle-layout',
    'open-settings',
    'toggle-theme',
    'export-zip',
    'shortcuts',
    'new-node',
  ]) {
    await page.keyboard.press('ArrowDown')
    await expect(page.getByTestId(`palette-command-${id}`)).toHaveAttribute('aria-selected', 'true')
  }
  await page.keyboard.press('Escape')
  await expect(palette(page)).toHaveCount(0)
  await expect(page.getByTestId('open-search')).toBeFocused()

  await openFromPalette(page, 'go to map')
  await expect(crumbs(page)).toHaveText(['Home', 'PWN'])
  // Toggling the layout reaches the map that is already open.
  await expect(page.getByRole('button', { name: 'Radial' })).toHaveAttribute('aria-pressed', 'true')
  await openFromPalette(page, 'layout')
  await expect(page.getByRole('button', { name: 'Horizontal' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await openFromPalette(page, 'theme')
  await expect(page.locator('html')).toHaveClass(/light/)
  await page.keyboard.press('Control+k')
  await page.keyboard.type('pw')
  await expect(page.getByTestId('palette-node')).toHaveCount(1)
  await capture(page, 'm5-palette-light.png')
  // The same shortcut closes it, and it does not open over another dialog.
  await page.keyboard.press('Control+k')
  await expect(palette(page)).toHaveCount(0)
  await openFromPalette(page, 'settings')
  await expect(page).toHaveURL(/#\/settings$/)
  expect(errors).toEqual([])
})

test('opening the palette while writing keeps the text and returns to it [FR-SRC-01, FR-CVS-04]', async ({
  page,
}) => {
  await page.goto('/#/n/__root__')
  await expect(page.getByTestId('canvas-workspace')).toBeVisible()
  await page.getByRole('button', { name: 'Add text' }).first().click()
  await page.keyboard.type('before  after')
  for (let i = 0; i < 6; i += 1) await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Control+k')
  await page.keyboard.type('zzz')
  await expect(page.getByText('No matching nodes.')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(palette(page)).toHaveCount(0)
  // At once, and at the old caret position.
  await page.keyboard.type('and')
  await expect(page.locator('.ProseMirror')).toHaveText('before and after')
})

test('E6: link two nodes, follow the backlink, and see it break after a delete [T5.3, FR-LNK-01, FR-LNK-02, FR-LNK-03]', async ({
  page,
}) => {
  const errors = watchErrors(page)
  await page.goto('/#/n/__root__')
  await expect(page.getByTestId('canvas-workspace')).toBeVisible()
  await expect(page.getByText('Home cannot have links of its own.')).toBeVisible()
  await newNode(page, 'Heap')
  await expect(heading(page, 'Heap')).toBeVisible()
  await page.getByRole('link', { name: 'Home', exact: true }).click()
  await expect(heading(page, 'Home')).toBeVisible()
  await newNode(page, 'Stack')
  await expect(heading(page, 'Stack')).toBeVisible()

  await page.getByTestId('node-page-add-link').click()
  const options = page.getByTestId('add-link-option')
  await expect(options).toHaveText(['HeapHome'])
  await page.getByTestId('add-link-search').fill('nothing like it')
  await expect(page.getByText('No matching nodes.')).toBeVisible()
  await page.getByTestId('add-link-search').fill('hea')
  await options.first().click()
  await page.getByTestId('add-link-label').fill('compare with')
  await capture(page, 'm5-add-link-dark.png')
  await page.getByTestId('add-link-submit').click()
  const link = page.getByTestId('node-page-link')
  await expect(link).toContainText('Heap')
  await expect(link).toContainText('compare with')

  // The other side shows the backlink; it cannot be linked twice.
  await link.getByRole('link').click()
  await expect(heading(page, 'Heap')).toBeVisible()
  await expect(page.getByText('Backlinks (1)')).toBeVisible()
  await capture(page, 'm5-backlink-dark.png')
  await page.getByTestId('node-page-backlinks').getByRole('link', { name: /Stack/ }).click()
  await expect(heading(page, 'Stack')).toBeVisible()
  await page.getByTestId('node-page-add-link').click()
  await expect(options).toHaveCount(0)
  await page.keyboard.press('Control+k')
  await expect(palette(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Cancel' }).click()

  // Delete the target on the map: the link stays, marked as broken, also after a reload.
  await openFromPalette(page, 'heap', 'Alt+Enter')
  await page.getByTestId('node-action-more').click()
  await page.getByTestId('node-action-delete').click()
  await page.getByTestId('delete-node-confirm').click()
  await expect(crumbs(page)).toHaveText(['Home'])
  await openFromPalette(page, 'stack', 'Alt+Enter')
  const broken = page.getByTestId('node-page-link-broken')
  await expect(broken).toContainText('Deleted node')
  await expect(broken).toContainText('compare with')
  await expect(broken.getByRole('link')).toHaveCount(0)
  await capture(page, 'm5-broken-link-dark.png')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(link).toContainText('Heap')

  await link.getByRole('button', { name: 'Remove link to Heap' }).click()
  await expect(page.getByText('No links yet.')).toBeVisible()
  await page.reload()
  await expect(page.getByText('No links yet.')).toBeVisible()
  expect(errors).toEqual([])
})
