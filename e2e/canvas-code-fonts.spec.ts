import { expect, test, type Page } from '@playwright/test'
import {
  VIEWPORT,
  capture as captureTo,
  comparePngs,
  seedRootCanvas,
  settle,
} from './canvas-helpers'

const SCREENS_DIR = process.env.KNOVITES_SCREENS_DIR || 'test-results/m4-code-screens'
const capture = (page: Page, filename: string) => captureTo(page, SCREENS_DIR, filename)

const CODE: ReadonlyArray<readonly [string, string]> = [
  ['c', '#include <stdio.h>\nint main(void) {\n  puts("pwn"); // hi\n  return 0x2a;\n}'],
  ['cpp', 'template <typename T>\nauto twice(T x) { return x * 2; }'],
  ['python', 'from pwn import *\n\ndef leak(p):\n    return f"{u64(p.recv(8)):#x}"  # libc'],
  ['bash', 'for f in *.bin; do\n  echo "size: $(wc -c < "$f")"\ndone'],
  ['x86asm', '_start:\n  mov rax, 0x3b ; execve\n  lea rdi, [rel path]\n  syscall'],
  ['javascript', 'const hex = (n) => `0x${n.toString(16)}`'],
  ['json', '{ "arch": "amd64", "nx": true, "pie": null }'],
  ['plaintext', 'int main(void) { return 0; } stays plain'],
]
const FONTS = [
  ['Lora Variable', "'Lora Variable', Lora, Georgia, serif"],
  [
    'JetBrains Mono Variable',
    "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, monospace",
  ],
  ['Caveat Variable', "'Caveat Variable', Caveat, 'Comic Sans MS', cursive"],
  [
    'Space Grotesk Variable',
    "'Space Grotesk Variable', 'Space Grotesk', ui-sans-serif, sans-serif",
  ],
  ['Source Serif 4 Variable', "'Source Serif 4 Variable', 'Source Serif 4', Georgia, serif"],
] as const

const box = (x: number, y: number, w: number, z: string, content: unknown[]) => ({
  type: 'text',
  x,
  y,
  w,
  z,
  style: { bg: 'auto', border: 'auto' },
  content: { type: 'doc', content },
  updatedAt: '2026-12-22T08:00:00Z',
})

const codeId = (index: number) => `e_code000${index}`
const FONT_ID = 'e_fonts001'

const elements: Record<string, unknown> = {
  [FONT_ID]: box(
    940,
    0,
    420,
    'b0',
    FONTS.map(([name, css]) => ({
      type: 'paragraph',
      content: [
        {
          type: 'text',
          text: `${name}: heap 0123 `,
          marks: [{ type: 'textStyle', attrs: { fontFamily: css } }],
        },
        {
          type: 'text',
          text: 'bold italic',
          marks: [
            { type: 'bold' },
            { type: 'italic' },
            { type: 'textStyle', attrs: { fontFamily: css } },
          ],
        },
      ],
    })),
  ),
}
CODE.forEach(([language, text], index) => {
  elements[codeId(index)] = box((index % 2) * 470, Math.floor(index / 2) * 190, 450, `a${index}`, [
    { type: 'codeBlock', attrs: { language }, content: [{ type: 'text', text }] },
  ])
})

const loadedFamilies = (page: Page) =>
  page.evaluate(() =>
    [...document.fonts]
      .filter((face) => face.status === 'loaded')
      .map((face) => face.family.replace(/["']/g, '')),
  )

test.describe('Highlighted code and self-hosted fonts [FR-TXT-01, FR-TXT-03, FR-TXT-08]', () => {
  test('all fonts come from the app itself, and only when a note uses them', async ({ page }) => {
    const foreign: string[] = []
    page.on('request', (request) => {
      const url = new URL(request.url())
      if (url.protocol.startsWith('http') && url.hostname !== '127.0.0.1') foreign.push(url.href)
    })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize(VIEWPORT)
    await page.goto('/#/n/__root__')
    await expect(page.getByTestId('canvas-workspace')).toBeVisible()
    await settle(page)
    const before = await loadedFamilies(page)
    for (const [name] of FONTS) expect(before).not.toContain(name)

    await seedRootCanvas(page, { schema: 2, elements })
    await page.reload()
    await expect(page.getByTestId(`canvas-text-node-${FONT_ID}`)).toBeVisible()
    await expect
      .poll(async () => {
        const loaded = await loadedFamilies(page)
        return FONTS.filter(([name]) => !loaded.includes(name)).map(([name]) => name)
      })
      .toEqual([])
    expect(foreign).toEqual([])
    await capture(page, 'm4-code-and-fonts-dark.png')
    await page.getByRole('button', { name: 'Switch to light theme' }).click()
    await capture(page, 'm4-code-and-fonts-light.png')
  })

  test('every language and font looks the same in static and edit mode', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width: 1700, height: 1000 })
    await page.goto('/#/n/__root__')
    await expect(page.getByTestId('canvas-workspace')).toBeVisible()
    await seedRootCanvas(page, { schema: 2, elements })
    await page.reload()
    await expect(page.getByTestId(`canvas-text-node-${FONT_ID}`)).toBeVisible()
    await page.addStyleTag({
      content:
        ".ProseMirror { caret-color: transparent !important; } .knovites-canvas-card[data-editing='true'] { outline: none !important; } .knovites-drag-handle { display: none !important; }",
    })
    await settle(page)
    for (const id of [FONT_ID, ...CODE.map((_, index) => codeId(index))]) {
      await page.mouse.move(5, 995)
      const still = await page
        .getByTestId(`canvas-card-surface-${id}`)
        .screenshot({ animations: 'disabled' })
      await page.getByTestId(`canvas-card-surface-${id}`).dblclick({ position: { x: 20, y: 8 } })
      await expect(page.getByTestId('canvas-workspace')).toHaveAttribute('data-editing-id', id)
      await page.mouse.move(5, 995)
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
      const live = await page
        .getByTestId(`canvas-editing-card-surface-${id}`)
        .screenshot({ animations: 'disabled' })
      const diff = comparePngs(still, live, 1)
      expect(diff, id).toMatchObject({ sameSize: true, beyondTolerance: 0 })
      await page.mouse.click(5, 995)
      await expect(page.getByTestId('canvas-workspace')).not.toHaveAttribute('data-editing-id')
    }
  })
})
