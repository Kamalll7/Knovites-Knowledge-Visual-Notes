import { expect, test, type Page } from '@playwright/test'
import {
  VIEWPORT,
  capture as captureTo,
  comparePngs,
  readRootElements,
  seedRootCanvas,
  settle,
  waitSaved,
} from './canvas-helpers'

const SCREENS_DIR = process.env.KNOVITES_SCREENS_DIR || 'test-results/t45-screens'
const capture = (page: Page, filename: string) => captureTo(page, SCREENS_DIR, filename)

const RICH_ID = 'e_rich0001'
const PLAIN_ID = 'e_plain001'

const t = (text: string, marks?: Array<Record<string, unknown>>) => ({
  type: 'text',
  text,
  ...(marks ? { marks } : {}),
})

const RICH_DOC = {
  schema: 2,
  elements: {
    [RICH_ID]: {
      type: 'text',
      x: 40,
      y: 40,
      w: 340,
      z: 'a0',
      style: { bg: 'auto', border: 'auto' },
      content: {
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 2 }, content: [t('Parity check')] },
          {
            type: 'paragraph',
            content: [
              t('Mixed '),
              t('bold', [{ type: 'bold' }]),
              t(', '),
              t('italic', [{ type: 'italic' }]),
              t(', '),
              t('code', [{ type: 'code' }]),
              t(' and '),
              t('link', [{ type: 'link', attrs: { href: 'https://example.com' } }]),
              t('.'),
            ],
          },
          {
            type: 'bulletList',
            content: [
              { type: 'listItem', content: [{ type: 'paragraph', content: [t('first item')] }] },
              { type: 'listItem', content: [{ type: 'paragraph', content: [t('second item')] }] },
            ],
          },
          {
            type: 'codeBlock',
            attrs: { language: 'c' },
            content: [t('int main(void) {\n  return 0;\n}')],
          },
          { type: 'paragraph', content: [t('Tail paragraph after code: office fluffy affirm.')] },
        ],
      },
      updatedAt: '2026-12-02T10:00:00Z',
    },
    [PLAIN_ID]: {
      type: 'text',
      x: 440,
      y: 40,
      w: 280,
      z: 'a1',
      style: { bg: 'auto', border: 'auto' },
      content: {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [t('Whole box formatting target')] },
          { type: 'paragraph', content: [t('second paragraph')] },
        ],
      },
      updatedAt: '2026-12-02T10:00:00Z',
    },
  },
}

async function openRichHome(page: Page) {
  await page.goto('/#/n/__root__')
  await expect(page.getByTestId('canvas-workspace')).toBeVisible()
  await seedRootCanvas(page, RICH_DOC)
  await page.reload()
  await expect(page.getByTestId(`canvas-text-node-${RICH_ID}`)).toBeVisible()
  await expect(page.getByTestId('canvas-workspace')).toHaveAttribute('data-element-count', '2')
}

function nodeTypes(content: unknown): string[] {
  const out: string[] = []
  const walk = (n: unknown) => {
    if (!n || typeof n !== 'object') return
    const node = n as { type?: string; content?: unknown[] }
    if (node.type) out.push(node.type)
    for (const c of node.content ?? []) walk(c)
  }
  walk(content)
  return out
}

test.describe('Canvas rich text E2E [T4.5, FR-TXT-02, FR-TXT-03, FR-TXT-05, FR-TXT-06, FR-TXT-08]', () => {
  test.beforeEach(async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize(VIEWPORT)
  })

  test('static and edit rendering of the same box are pixel-identical (outside the focus ring)', async ({
    page,
  }) => {
    await openRichHome(page)
    // Hide the caret and keep the pointer away from hover overlays for both captures.
    // The edit focus ring is excluded explicitly (S2 → M4 requirement); everything else must match.
    await page.addStyleTag({
      content:
        ".ProseMirror { caret-color: transparent !important; } .knovites-canvas-card[data-editing='true'] { outline: none !important; }",
    })
    await page.mouse.move(5, VIEWPORT.height - 5)
    await settle(page)
    const staticShot = await page.getByTestId(`canvas-card-surface-${RICH_ID}`).screenshot({
      animations: 'disabled',
    })

    await page
      .getByTestId(`canvas-card-surface-${RICH_ID}`)
      .dblclick({ position: { x: 20, y: 12 } })
    await expect(page.getByTestId('canvas-workspace')).toHaveAttribute('data-editing-id', RICH_ID)
    await page.mouse.move(5, VIEWPORT.height - 5)
    // Focus effects are excluded explicitly too: while the editor is focused Chromium paints the
    // code block's rounded corners slightly differently (22 px, ±1 colour unit, measured
    // 2026-12-02). Blurring keeps the live editor mounted with identical layout and styles.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    // Strict byte equality is not reliable: Chromium intermittently anti-aliases the code block's
    // rounded corners ±1 colour unit differently in the editor portal layer (22 px, measured
    // 2026-12-02, see docs/open-questions.md). Require every pixel within 1 unit and record the
    // count; any real layout/style/text difference exceeds that immediately.
    const editShot = await page
      .getByTestId(`canvas-editing-card-surface-${RICH_ID}`)
      .screenshot({ animations: 'disabled' })
    const result = comparePngs(staticShot, editShot, 1)
    test.info().annotations.push({
      type: 'parity',
      description: `differing=${result.differing} beyondTolerance=${result.beyondTolerance} maxDelta=${result.maxDelta}`,
    })
    expect(result.sameSize).toBe(true)
    expect(result.beyondTolerance).toBe(0)
    expect(result.maxDelta).toBeLessThanOrEqual(1)

    const staticBox = await page.getByTestId(`canvas-text-node-${RICH_ID}`).boundingBox()
    const editBox = await page.getByTestId(`canvas-editing-text-node-${RICH_ID}`).boundingBox()
    expect(editBox!.height).toBeCloseTo(staticBox!.height, 0)
    // The live editor stayed mounted for the whole comparison.
    await expect(page.getByTestId('canvas-workspace')).toHaveAttribute('data-editing-id', RICH_ID)
    await expect(page.locator('.ProseMirror')).toHaveCount(1)
  })

  test('Markdown input rules, code language + copy, links, and whole-box formatting persist', async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })
    await openRichHome(page)
    const workspace = page.getByTestId('canvas-workspace')

    // 1. Markdown input rules in a fresh box (FR-TXT-02).
    await page.getByTestId('canvas-tool-text').click()
    let before = await readRootElements(page)
    await page.mouse.click(560, 470)
    await expect(workspace).toHaveAttribute('data-editing-id', /^e_/)
    const newId = (await workspace.getAttribute('data-editing-id'))!
    await page.keyboard.type('# Notes')
    await page.keyboard.press('Enter')
    await page.keyboard.type('- alpha')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    await page.keyboard.type('1. one')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    await page.keyboard.type('**strong** and *soft* and `tick` ')
    await page.keyboard.press('Enter')
    await page.keyboard.type('```python ')
    await page.keyboard.type('print("hi")')
    await waitSaved(page, before)
    await expect
      .poll(async () => nodeTypes((await readRootElements(page))[newId]?.content))
      .toEqual(expect.arrayContaining(['heading', 'bulletList', 'orderedList', 'codeBlock']))
    let saved = JSON.stringify((await readRootElements(page))[newId]!.content)
    expect(saved).toContain('"type":"bold"')
    expect(saved).toContain('"type":"italic"')
    expect(saved).toContain('"type":"code"')
    expect(saved).toContain('"language":"python"')

    // 2. Code language picker in the floating toolbar (FR-TXT-01/03).
    await expect(page.getByTestId('canvas-format-code-language')).toHaveValue('python')
    before = await readRootElements(page)
    await page.getByTestId('canvas-format-code-language').selectOption('bash')
    await waitSaved(page, before)
    saved = JSON.stringify((await readRootElements(page))[newId]!.content)
    expect(saved).toContain('"language":"bash"')

    // 3. Link with a blocked scheme is refused; https is accepted (FR-TXT-06).
    await page
      .getByTestId(`canvas-editor-${newId}`)
      .getByText('Notes')
      .dblclick({ position: { x: 12, y: 12 } })
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('Notes')
    await page.getByTestId('canvas-format-link').click()
    await page.getByTestId('canvas-link-input').fill('javascript:alert(1)')
    await page.getByTestId('canvas-link-apply').click()
    await expect(page.getByRole('alert')).toContainText('Only http')
    before = await readRootElements(page)
    await page.getByTestId('canvas-link-input').fill('https://example.org/notes')
    await page.getByTestId('canvas-link-apply').click()
    await waitSaved(page, before)
    saved = JSON.stringify((await readRootElements(page))[newId]!.content)
    expect(saved).toContain('https://example.org/notes')
    expect(saved).not.toContain('javascript:')

    // Screenshot: edit mode with code language picker (dark default theme).
    await page.getByTestId(`canvas-editor-${newId}`).getByText('print').click()
    await capture(page, 't4.5-edit-code-language-dark.png')

    // 4. Exit; static render shows the link safely and the code block copy button copies raw code.
    await page.keyboard.press('Escape')
    await expect(workspace).not.toHaveAttribute('data-editing-id', /.+/)
    const staticCard = page.getByTestId(`canvas-card-surface-${newId}`)
    const link = staticCard.getByRole('link', { name: 'Notes' })
    await expect(link).toHaveAttribute('href', 'https://example.org/notes')
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    await expect(link).toHaveAttribute('target', '_blank')
    await staticCard.locator('.knovites-code-block').hover()
    await expect(staticCard.getByTestId('code-block-language')).toHaveText('Bash')
    await staticCard.getByTestId('code-block-copy').click()
    await expect(staticCard.getByTestId('code-block-copy')).toHaveAttribute('data-copied', 'true')
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('print("hi")')
    await capture(page, 't4.5-static-code-copy-dark.png')

    // 5. Whole-box formatting without edit mode (FR-TXT-05): select the plain box, Ctrl+B, toolbar I.
    await page.getByTestId(`canvas-card-surface-${PLAIN_ID}`).click({ position: { x: 30, y: 15 } })
    await expect(workspace).toHaveAttribute('data-selected-count', '1')
    before = await readRootElements(page)
    await page.keyboard.press('ControlOrMeta+b')
    await page.getByTestId('canvas-box-italic').click()
    await expect(page.getByTestId('canvas-box-bold')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByTestId('canvas-box-italic')).toHaveAttribute('aria-pressed', 'true')
    await waitSaved(page, before)
    await expect
      .poll(async () => JSON.stringify((await readRootElements(page))[PLAIN_ID]!.content))
      .toContain('"italic"')
    const plain = (await readRootElements(page))[PLAIN_ID]!.content as {
      content: Array<{ content: Array<{ marks?: Array<{ type: string }> }> }>
    }
    for (const paragraph of plain.content) {
      for (const run of paragraph.content) {
        expect(run.marks?.map((m) => m.type)).toEqual(['bold', 'italic'])
      }
    }
    await expect(workspace).not.toHaveAttribute('data-editing-id', /.+/)
    await expect(
      page
        .locator(
          `[data-testid="canvas-card-surface-${PLAIN_ID}"] strong em, [data-testid="canvas-card-surface-${PLAIN_ID}"] em strong`,
        )
        .first(),
    ).toBeVisible()
    await page.mouse.move(5, VIEWPORT.height - 5)
    await capture(page, 't4.5-whole-box-format-dark.png')

    // 6. Reload persistence.
    await page.reload()
    await expect(page.getByTestId(`canvas-card-surface-${newId}`).locator('h1')).toHaveText('Notes')
    await expect(page.getByTestId(`canvas-card-surface-${newId}`).locator('ul li')).toHaveText(
      'alpha',
    )
    await expect(page.getByTestId(`canvas-card-surface-${newId}`).locator('ol li')).toHaveText(
      'one',
    )

    expect(errors).toEqual([])
  })
})
