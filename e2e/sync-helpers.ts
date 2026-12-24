import type { Page } from '@playwright/test'
import { FakeGitHub } from '../src/testing/fake-github/index'

/** Answers every request to GitHub from memory. Nothing leaves the machine. */
export async function serveFakeGitHub(page: Page, github: FakeGitHub) {
  await page.route('https://api.github.com/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const answer = await github.handle({
      method: request.method(),
      path: url.pathname + url.search,
      headers: await request.allHeaders(),
      body: request.postData(),
    })
    if (answer === 'network-error') return route.abort('failed')
    await route.fulfill({
      status: answer.status,
      headers: {
        ...answer.headers,
        'access-control-allow-origin': '*',
        'access-control-expose-headers':
          'etag, retry-after, x-ratelimit-remaining, x-ratelimit-reset',
      },
      body: typeof answer.body === 'string' ? answer.body : Buffer.from(answer.body),
    })
  })
}

export const META_FILE = {
  'knovites.json': `${JSON.stringify({ createdAt: '2026-12-01T00:00:00Z', schema: 1, title: 'Knovites' }, null, 2)}\n`,
}

export function nodeFile(id: string, title: string, order = 'a0'): string {
  const node = {
    schema: 1,
    id,
    title,
    type: 'concept',
    status: 'none',
    tags: [],
    order,
    color: null,
    links: [],
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  }
  return `${JSON.stringify(node, null, 2)}\n`
}

export function canvasFile(
  texts: Record<string, { text: string; x?: number; y?: number }>,
): string {
  const elements = Object.fromEntries(
    Object.entries(texts).map(([id, { text, x = 40, y = 40 }]) => [
      id,
      {
        type: 'text',
        x,
        y,
        w: 300,
        z: 'a0',
        style: { bg: 'auto', border: 'auto' },
        updatedAt: '2026-12-01T00:00:00Z',
        content: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
        },
      },
    ]),
  )
  return `${JSON.stringify({ elements, schema: 2 }, null, 2)}\n`
}

export async function fillConnectForm(page: Page, github: FakeGitHub, token = github.token) {
  await page.getByLabel('Repository', { exact: true }).fill(`${github.owner}/${github.repo}`)
  await page.getByLabel(/^Fine-grained token/).fill(token)
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
}

/** Connects to a repository that already has notes, from the welcome screen. */
export async function connectToNotes(page: Page, github: FakeGitHub) {
  await page.goto('./')
  await page.getByRole('button', { name: 'Connect GitHub', exact: true }).click()
  await fillConnectForm(page, github)
  await page.getByRole('button', { name: 'Done' }).click()
}
