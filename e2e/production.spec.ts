import { expect, test } from '@playwright/test'
import { FakeGitHub } from '../src/testing/fake-github/index'
import { VIEWPORT } from './canvas-helpers'
import { META_FILE, canvasFile, connectToNotes, nodeFile, serveFakeGitHub } from './sync-helpers'

const PWN = '01KZ0000000000000000000001'
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

test('the production build works within its Content Security Policy [spec-ui-nfr §7.3]', async ({
  page,
}) => {
  const problems: string[] = []
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text())
  })
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      console.error(`CSP: ${event.effectiveDirective} ${event.blockedURI} ${event.sourceFile}`)
    })
  })
  await page.setViewportSize(VIEWPORT)
  const github = new FakeGitHub()
  await github.commitFiles({
    ...META_FILE,
    'pwn/node.json': nodeFile(PWN, 'PWN'),
    'pwn/canvas.json': canvasFile({ e_aaaaaaaa: { text: 'Original text' } }),
  })
  await serveFakeGitHub(page, github)
  await connectToNotes(page, github)
  await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveCount(1)

  // Search worker.
  await page.keyboard.press('Control+K')
  await page.getByTestId('palette-input').fill('original')
  await expect(page.getByTestId('palette-snippet')).toContainText('Original')
  await page.keyboard.press('Alt+Enter')

  // Editor with its own styles, a code block with highlighting, and an image from a blob.
  const card = page.getByTestId('canvas-text-node-e_aaaaaaaa')
  await card.dblclick()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('```python ')
  await page.keyboard.type('print("hi")')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.mouse.move(700, 600)
  await page.evaluate((base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
    const clipboardData = new DataTransfer()
    clipboardData.items.add(new File([bytes], 'dot.png', { type: 'image/png' }))
    document.body.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
    )
  }, PNG)
  await expect(page.locator('[data-testid^="canvas-image-node-"] img')).toBeVisible()

  await page.keyboard.press('Control+S')
  await expect.poll(() => Object.keys(github.files()).join()).toContain('assets/')
  await page.getByRole('link', { name: 'Settings' }).click()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export zip' }).click(),
  ])
  expect(await download.failure()).toBeNull()
  expect(problems).toEqual([])

  // The policy is really in force: other hosts are out of reach.
  const reached = await page.evaluate(() =>
    fetch('https://example.com/').then(
      () => true,
      () => false,
    ),
  )
  expect(reached).toBe(false)
  await expect.poll(() => problems.join()).toContain('CSP: connect-src')
})
