import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { canvasFile, nodeFile } from './sync-helpers'

const REPO = process.env.KNOVITES_QA_REPO ?? ''
const TOKEN = process.env.KNOVITES_QA_TOKEN ?? ''
const API = `https://api.github.com/repos/${REPO}`
const RUN = Date.now().toString(36)
const PWN = '01KZ0000000000000000000001'

/** Direct access, as "someone else" who works on the repository. */
async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    method: init.method ?? 'GET',
    cache: 'no-store',
    headers: { authorization: `Bearer ${TOKEN}`, accept: 'application/vnd.github+json' },
    ...(init.body ? { body: JSON.stringify(init.body) } : {}),
  })
  if (!response.ok) throw new Error(`${init.method ?? 'GET'} ${path}: ${response.status}`)
  return (await response.json()) as T
}
const head = async (branch: string) =>
  (await api<{ object: { sha: string } }>(`/git/ref/heads/${branch}`)).object.sha
/** Follows the parents. The commit list of GitHub can lag behind for a moment. */
async function commitCount(branch: string): Promise<number> {
  let sha: string | undefined = await head(branch)
  let count = 0
  while (sha) {
    const commit: { parents: Array<{ sha: string }> } = await api(`/git/commits/${sha}`)
    sha = commit.parents[0]?.sha
    count += 1
  }
  return count
}
const paths = async (branch: string) =>
  (
    await api<{ tree: Array<{ path: string; type: string }> }>(
      `/git/trees/${await head(branch)}?recursive=1`,
    )
  ).tree.flatMap((entry) => (entry.type === 'blob' ? [entry.path] : []))
const read = async (branch: string, path: string) => {
  const file = await api<{ content: string }>(`/contents/${path}?ref=${await head(branch)}`)
  return Buffer.from(file.content, 'base64').toString('utf8')
}
async function commit(branch: string, files: Record<string, string>) {
  const parent = await head(branch)
  const tree = await api<{ sha: string }>('/git/trees', {
    method: 'POST',
    body: {
      base_tree: parent,
      tree: Object.entries(files).map(([path, content]) => ({
        path,
        content,
        mode: '100644',
        type: 'blob',
      })),
    },
  })
  const made = await api<{ sha: string }>('/git/commits', {
    method: 'POST',
    body: { message: 'qa: edit from elsewhere', tree: tree.sha, parents: [parent] },
  })
  await api(`/git/refs/heads/${branch}`, { method: 'PATCH', body: { sha: made.sha } })
}
/** Every scenario works on its own branch, so that they cannot disturb each other. */
async function newBranch(name: string, files: Record<string, string>): Promise<string> {
  const branch = `qa-${RUN}-${name}`
  await api('/git/refs', {
    method: 'POST',
    body: { ref: `refs/heads/${branch}`, sha: await head('main') },
  })
  await commit(branch, files)
  return branch
}

const status = (page: Page) => page.getByTestId('sync-indicator')
const expectStatus = (page: Page, value: string) =>
  expect(status(page)).toHaveAttribute('data-status', value)
async function submitForm(page: Page, branch: string, token: string) {
  await page.getByLabel('Repository', { exact: true }).fill(REPO)
  await page.getByLabel('Branch', { exact: true }).fill(branch)
  // Not `fill`: a failure would print its argument.
  await page.getByLabel(/^Fine-grained token/).evaluate((input: HTMLInputElement) => input.focus())
  await page.keyboard.insertText(token)
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
}
async function connect(page: Page, branch: string) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect GitHub', exact: true }).click()
  await submitForm(page, branch, TOKEN)
  await page.getByRole('button', { name: 'Done' }).click()
}
const comeBack = (page: Page) =>
  page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
async function writeAtEnd(page: Page, elementId: string, text: string) {
  await page.getByTestId(`canvas-text-node-${elementId}`).dblclick()
  await page.keyboard.press('Control+End')
  await page.keyboard.type(text)
  await page.keyboard.press('Escape')
}
const NOTE = {
  'pwn/node.json': nodeFile(PWN, 'PWN'),
  'pwn/canvas.json': canvasFile({ e_aaaaaaaa: { text: 'Shared' } }),
}

/** Prints what went wrong: refused requests, and the log of the app. Neither contains the token. */
test.beforeEach(({ context, browser }) => {
  const watch = (target: BrowserContext) =>
    target.on('response', async (response) => {
      if (!response.url().startsWith(API) || response.status() < 400) return
      const { message } = (await response.json().catch(() => ({}))) as { message?: string }
      const request = response.request()
      console.log(
        'QA_REFUSED',
        response.status(),
        request.method(),
        new URL(request.url()).pathname,
        message,
      )
    })
  watch(context)
  browser.on('context', watch)
})
test.afterEach(async ({ browser }, info) => {
  if (info.status === info.expectedStatus) return
  for (const page of browser.contexts().flatMap((context) => context.pages())) {
    const log = await page
      .evaluate(
        () =>
          new Promise<unknown[]>((resolve) => {
            const open = indexedDB.open('knovites-local')
            open.onsuccess = () => {
              const all = open.result.transaction('errorLog').objectStore('errorLog').getAll()
              all.onsuccess = () => resolve(all.result)
            }
          }),
      )
      .catch(() => [])
    console.log('QA_LOG', JSON.stringify(log))
  }
})

test.beforeAll(async () => {
  // Guards against ever writing to a repository with real notes.
  expect(REPO, 'KNOVITES_QA_REPO must be a test repository').toMatch(/^[\w-]+\/[\w.-]+-test$/)
  expect((await api<{ private: boolean }>('')).private).toBe(true)
})

test('1. an empty repository: initialize, and the first node arrives as a commit', async ({
  page,
}) => {
  const empty = await fetch(`${API}/commits`, { headers: { authorization: `Bearer ${TOKEN}` } })
  test.skip(empty.status !== 409, 'The repository is not empty any more.')
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect GitHub', exact: true }).click()
  await submitForm(page, '', TOKEN)
  await expect(page.getByTestId('connect-dialog')).toContainText('This repository is empty')
  await page.getByRole('button', { name: 'Initialize here' }).click()
  await page.getByRole('button', { name: 'Done' }).click()
  await expectStatus(page, 'synced')
  await page.getByTestId('create-first-node').click()
  await page.getByTestId('create-first-node-input').fill('First note')
  await page.getByTestId('create-first-node-input').press('Enter')
  await expectStatus(page, 'saved-locally')
  await page.keyboard.press('Control+S')
  await expectStatus(page, 'synced')
  expect(await commitCount('main')).toBe(2)
  expect(await paths('main')).toContain('first-note/node.json')
})

test('2. two browsers: live updates, an image, a conflict, and Keep both', async ({ browser }) => {
  const branch = await newBranch('two', NOTE)
  const [a, b] = await Promise.all(
    [0, 1].map(async () =>
      (await browser.newContext({ baseURL: 'http://127.0.0.1:4175' })).newPage(),
    ),
  )
  for (const page of [a!, b!]) {
    await connect(page, branch)
    await expectStatus(page, 'synced')
    await page.goto(`/#/n/${PWN}`)
    await expect(page.getByTestId('canvas-text-node-e_aaaaaaaa')).toContainText('Shared')
  }
  await writeAtEnd(a!, 'e_aaaaaaaa', ' from A')
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  )
  const chooser = a!.waitForEvent('filechooser')
  await a!.getByTestId('canvas-tool-image').click()
  await (await chooser).setFiles({ name: 'dot.png', mimeType: 'image/png', buffer: png })
  await expect(a!.locator('[data-testid^="canvas-image-node-"]')).toHaveCount(1)
  // It lands on top of the text, which has to stay clickable.
  for (let i = 0; i < 20; i += 1) await a!.keyboard.press('Shift+ArrowDown')
  await a!.keyboard.press('Control+S')
  await expectStatus(a!, 'synced')
  expect((await paths(branch)).filter((path) => path.startsWith('pwn/assets/'))).toHaveLength(1)

  await expect(async () => {
    await comeBack(b!)
    await expect(b!.getByTestId('canvas-text-node-e_aaaaaaaa')).toContainText('from A', {
      timeout: 4000,
    })
  }).toPass()
  await expect
    .poll(() =>
      b!
        .locator('[data-testid^="canvas-image-node-"] img')
        .evaluateAll((images) => images.map((image) => (image as HTMLImageElement).naturalWidth)),
    )
    .toEqual([1])

  await writeAtEnd(a!, 'e_aaaaaaaa', ', again A')
  await writeAtEnd(b!, 'e_aaaaaaaa', ', but B')
  await a!.keyboard.press('Control+S')
  await expectStatus(a!, 'synced')
  await b!.keyboard.press('Control+S')
  await expectStatus(b!, 'conflict')
  await status(b!).click()
  await b!.getByRole('button', { name: 'Review 1 conflict' }).click()
  await b!.getByRole('radio', { name: 'Keep both' }).check()
  await b!.getByRole('button', { name: 'Apply 1 decision' }).click()
  await expectStatus(b!, 'synced')
  await expect(async () => {
    await comeBack(a!)
    await expect(a!.locator('[data-testid^="canvas-text-node-"]')).toHaveCount(2, { timeout: 4000 })
  }).toPass()
  const sent = await read(branch, 'pwn/canvas.json')
  expect(sent).toContain('again A')
  expect(sent).toContain('but B')
})

test('3. a wrong token, and a token that stops working: clear messages, edits are safe', async ({
  page,
}) => {
  const branch = await newBranch('token', NOTE)
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect GitHub', exact: true }).click()
  await submitForm(page, branch, 'github_pat_wrong')
  await expect(page.getByTestId('connect-error')).toContainText('rejected the token')
  await connect(page, branch)
  await expectStatus(page, 'synced')
  // A page that was never opened may not be on this device yet, and then needs a working token.
  await page.goto(`/#/n/${PWN}`)
  await expect(page.getByTestId('canvas-text-node-e_aaaaaaaa')).toBeVisible()

  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('knovites-local')
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error)
    })
    const store = db.transaction('settings', 'readwrite').objectStore('settings')
    await new Promise<void>((resolve) => {
      const get = store.get('sync.connection')
      get.onsuccess = () => {
        const record = get.result as { value: object }
        store.put({
          ...record,
          value: { ...record.value, token: 'github_pat_revoked' },
        }).onsuccess = () => resolve()
      }
    })
    db.close()
  })
  await page.reload()
  await expectStatus(page, 'error')
  await expect(page.getByTestId('canvas-text-node-e_aaaaaaaa')).toBeVisible()
  await writeAtEnd(page, 'e_aaaaaaaa', ' and safe')
  await status(page).click()
  await expect(page.getByTestId('sync-panel')).toContainText('GitHub rejected the token')
  await page.getByRole('button', { name: 'Enter a new token' }).click()
  await submitForm(page, branch, TOKEN)
  await page.getByRole('button', { name: 'Done' }).click()
  await expectStatus(page, 'synced')
  expect(await read(branch, 'pwn/canvas.json')).toContain('and safe')
})

test('4. a node.json broken by hand is marked and never overwritten', async ({ page }) => {
  const branch = await newBranch('broken', NOTE)
  await connect(page, branch)
  await expectStatus(page, 'synced')
  const broken = '{ "schema": 1, "title": "PWN", oops'
  await commit(branch, { 'pwn/node.json': broken })
  await page.goto(`/#/n/${PWN}`)
  await expect(async () => {
    await comeBack(page)
    await expect(page.getByText(/is marked corrupt and opened read-only/)).toBeVisible({
      timeout: 4000,
    })
  }).toPass()
  await expect(page.getByTestId('canvas-text-node-e_aaaaaaaa')).toContainText('Shared')
  await expect(page.getByTestId('canvas-tool-text')).toHaveCount(0)
  await page.goto('/#/n/__root__')
  await page.getByRole('button', { name: 'Add text' }).click()
  await page.keyboard.type('Other work goes on')
  await page.keyboard.press('Control+S')
  // The text was not saved yet when the shortcut came, so the status still says "synced" here.
  await expect.poll(() => paths(branch)).toContain('canvas.json')
  await expectStatus(page, 'synced')
  expect(await read(branch, 'pwn/node.json')).toBe(broken)
  expect(await read(branch, 'canvas.json')).toContain('Other work goes on')
})

test('5. more than 200 nodes import without hitting the rate limit', async ({ page }) => {
  const files: Record<string, string> = {}
  for (let i = 0; i < 220; i += 1) {
    const id = `01KZ00000000000000000A${String(i).padStart(4, '0')}`
    const folder = i < 10 ? `topic-${i}` : `topic-${i % 10}/note-${i}`
    files[`${folder}/node.json`] = nodeFile(id, `Note ${i}`, `a${(i % 9) + 1}${i}1`)
    files[`${folder}/canvas.json`] = canvasFile({ e_aaaaaaaa: { text: `Body of note ${i}` } })
  }
  const branch = await newBranch('large', files)
  const calls: number[] = []
  page.on('response', (response) => {
    if (response.url().startsWith('https://api.github.com')) calls.push(response.status())
  })
  const started = Date.now()
  await connect(page, branch)
  await expectStatus(page, 'synced')
  const importMs = Date.now() - started
  await page.keyboard.press('Control+K')
  await expect(async () => {
    await page.getByTestId('palette-input').fill('')
    await page.getByTestId('palette-input').fill('Body of note 219')
    await expect(page.getByTestId('palette-node').first()).toContainText('219', { timeout: 2000 })
  }).toPass()
  console.log('QA_IMPORT', { importMs, allTextMs: Date.now() - started, requests: calls.length })
  expect(calls.filter((code) => code === 403 || code === 429)).toEqual([])
})

test('6. a connection lost during a push leaves no half commit, and the next push recovers', async ({
  page,
}) => {
  const branch = await newBranch('offline', NOTE)
  await connect(page, branch)
  await expectStatus(page, 'synced')
  await page.goto(`/#/n/${PWN}`)
  const before = await head(branch)

  // The client itself tries three times before it reports a problem.
  await page.route('**/git/commits', (route) => route.abort('connectionreset'), { times: 3 })
  await writeAtEnd(page, 'e_aaaaaaaa', ' one')
  await page.keyboard.press('Control+S')
  await expectStatus(page, 'error')
  expect(await head(branch)).toBe(before)
  await expectStatus(page, 'synced')
  expect(await read(branch, 'pwn/canvas.json')).toContain('Shared one')

  // "Synced" must be true at the moment it appears.
  for (const word of ['a', 'b', 'c', 'd']) {
    const previous = await head(branch)
    await writeAtEnd(page, 'e_aaaaaaaa', ` ${word}`)
    await expectStatus(page, 'saved-locally')
    await page.keyboard.press('Control+S')
    await expectStatus(page, 'synced')
    expect(await head(branch)).not.toBe(previous)
  }

  // The branch moves, but the answer never arrives.
  const commits = await commitCount(branch)
  let lost = false
  await page.route('**/git/refs/heads/**', async (route) => {
    if (lost || route.request().method() !== 'PATCH') return route.fallback()
    lost = true
    await route.fetch()
    await route.abort('connectionreset')
  })
  await writeAtEnd(page, 'e_aaaaaaaa', ' two')
  await page.keyboard.press('Control+S')
  await expect.poll(() => lost).toBe(true)
  await expectStatus(page, 'synced')
  expect(await commitCount(branch)).toBe(commits + 1)
  expect(await read(branch, 'pwn/canvas.json')).toContain('Shared one a b c d two')
})

test('7. two browsers that push at the same moment both succeed', async ({ browser }) => {
  const branch = await newBranch('race', {
    'pwn/node.json': nodeFile(PWN, 'PWN'),
    'pwn/canvas.json': canvasFile({
      e_aaaaaaaa: { text: 'Left' },
      e_bbbbbbbb: { text: 'Right', x: 420 },
    }),
  })
  const pages = await Promise.all(
    [0, 1].map(async () =>
      (await browser.newContext({ baseURL: 'http://127.0.0.1:4175' })).newPage(),
    ),
  )
  const elements = ['e_aaaaaaaa', 'e_bbbbbbbb']
  for (const page of pages) {
    await connect(page, branch)
    await expectStatus(page, 'synced')
    await page.goto(`/#/n/${PWN}`)
  }
  for (const round of [1, 2, 3]) {
    for (const [i, page] of pages.entries()) await writeAtEnd(page, elements[i]!, ` ${round}`)
    await Promise.all(pages.map((page) => page.keyboard.press('Control+S')))
    for (const page of pages) await expectStatus(page, 'synced')
  }
  const sent = await read(branch, 'pwn/canvas.json')
  expect(sent).toContain('Left 1 2 3')
  expect(sent).toContain('Right 1 2 3')
})
