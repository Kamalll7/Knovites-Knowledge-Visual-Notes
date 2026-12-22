import { describe, expect, it, vi } from 'vitest'
import { gitBlobSha } from '@/sync/git-blob'
import { GitHubClient, GitHubError } from '@/sync/github-client'
import { FakeGitHub, type FakeResponse } from '@/testing/fake-github'

function setup(options: { token?: string } = {}) {
  const github = new FakeGitHub()
  const sleep = vi.fn(async () => {})
  const client = new GitHubClient({
    owner: github.owner,
    repo: github.repo,
    token: options.token ?? github.token,
    fetch: github.fetch,
    sleep,
    now: () => 1_000_000,
    random: () => 0,
  })
  return { github, client, sleep }
}

const respond = (status: number, headers: Record<string, string> = {}, message = 'x') =>
  ({ status, headers, body: JSON.stringify({ message }) }) satisfies FakeResponse

async function errorOf(promise: Promise<unknown>): Promise<GitHubError> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  )
  if (!(error instanceof GitHubError)) throw new Error('expected a GitHubError')
  return error
}

describe('Git object SHAs [T6.1, T6.5]', () => {
  it('match real Git', async () => {
    expect(await gitBlobSha('')).toBe('e69de29bb2d1d6434b8b29ae775ad8c2e48c5391')
    expect(await gitBlobSha('hello\n')).toBe('ce013625030ba8dba906f756967f9e9ca394464a')
    const github = new FakeGitHub()
    await github.commitFiles({ 'hello.txt': 'hello\n' })
    // `git write-tree` for a tree holding only hello.txt.
    expect(github.commit(github.head()!).tree).toBe('aaa96ced2d9a1c8e72c56b253a0e2fe78393feb7')
  })
})

describe('fake GitHub semantics from spike S1 [T6.1]', () => {
  it('refuses a ref update that is not a fast-forward', async () => {
    const { github, client } = setup()
    const base = await github.commitFiles({ a: '1' })
    const tree = await client.createTree(await client.getCommitTree(base), [
      { path: 'b', content: '2' },
    ])
    const mine = await client.createCommit({ message: 'mine', tree, parent: base })
    const theirs = await github.commitFiles({ a: '3' })
    const error = await errorOf(client.updateHead('main', mine))
    expect(error).toMatchObject({ kind: 'not-fast-forward', status: 422 })
    expect(github.head()).toBe(theirs)
  })

  it('applies inline text, moves by SHA, and deletes; a missing delete fails the tree', async () => {
    const { github, client } = setup()
    const base = await github.commitFiles({ 'a/x.txt': 'x', 'a/y.txt': 'y' })
    const baseTree = await client.getCommitTree(base)
    const tree = await client.createTree(baseTree, [
      { path: 'b/x.txt', sha: await gitBlobSha('x') },
      { path: 'a/x.txt', sha: null },
      { path: 'c.txt', content: 'café' },
    ])
    await client.updateHead('main', await client.createCommit({ message: 'm', tree, parent: base }))
    expect(github.files()).toEqual({ 'a/y.txt': 'y', 'b/x.txt': 'x', 'c.txt': 'café' })
    const error = await errorOf(client.createTree(baseTree, [{ path: 'nope', sha: null }]))
    expect(error).toMatchObject({ kind: 'invalid', status: 422 })
  })

  it('answers 409 for an empty repository until the first file is created', async () => {
    const { github, client } = setup()
    expect((await errorOf(client.getHead('main'))).kind).toBe('empty-repo')
    await client.createFile('knovites.json', '{}', { message: 'init', branch: 'main' })
    expect(await client.getHead('main')).toMatchObject({ sha: github.head() })
  })
})

describe('GitHubClient [T6.2, FR-SYNC-06, FR-SYNC-08]', () => {
  it('reads blobs as raw bytes and creates them from bytes', async () => {
    const { github, client } = setup()
    await github.commitFiles({ a: 'x' })
    const bytes = Uint8Array.from({ length: 70_000 }, (_, i) => i % 256)
    const sha = await client.createBlob(bytes)
    expect(sha).toBe(await gitBlobSha(bytes))
    expect(await client.getBlob(sha)).toEqual(bytes)
  })

  it('polls with an ETag', async () => {
    const { github, client } = setup()
    await github.commitFiles({ a: '1' })
    const first = await client.getHead('main')
    if (first === 'unchanged') throw new Error('unexpected')
    expect(await client.getHead('main', { etag: first.etag })).toBe('unchanged')
    await github.commitFiles({ a: '2' })
    expect(await client.getHead('main', { etag: first.etag })).toMatchObject({ sha: github.head() })
  })

  it('retries server and network errors on reads, but sends a ref update only once', async () => {
    const { github, client, sleep } = setup()
    const head = await github.commitFiles({ a: '1' })
    github.addFault({ path: /ref/, respond: respond(502) })
    github.addFault({ path: /ref/, respond: 'network-error' })
    expect(await client.getHead('main')).toMatchObject({ sha: head })
    expect(sleep).toHaveBeenCalledTimes(2)
    github.addFault({ method: 'PATCH', respond: respond(502) })
    expect((await errorOf(client.updateHead('main', head))).kind).toBe('server')
    expect(github.requests.filter((r) => r.method === 'PATCH')).toHaveLength(1)
  })

  it.each([
    [respond(401), 'auth', null],
    [respond(403), 'forbidden', null],
    [respond(404), 'not-found', null],
    [
      respond(403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '2000' }),
      'rate-limit',
      2_000_000,
    ],
    [respond(429, { 'retry-after': '30' }), 'rate-limit', 1_030_000],
    [respond(403, {}, 'You have exceeded a secondary rate limit'), 'rate-limit', 1_060_000],
  ])('classifies %o as %s', async (response, kind, retryAt) => {
    const { github, client, sleep } = setup()
    github.addFault({ respond: response })
    expect(await errorOf(client.getRepo())).toMatchObject({ kind, retryAt })
    expect(sleep).not.toHaveBeenCalled()
  })

  it('keeps the token out of errors', async () => {
    const { client } = setup({ token: 'github_pat_secret' })
    const error = await errorOf(client.getRepo())
    expect(error.kind).toBe('auth')
    expect(JSON.stringify(error) + String(error.stack) + error.message).not.toContain('secret')
  })
})
