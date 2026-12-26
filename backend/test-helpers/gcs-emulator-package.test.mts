import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MockAgent } from 'undici/index.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { downloadFakeGcsArchive } from './gcs-emulator-package.mts'

const origin = 'https://release.example'
const path = '/fake-gcs-server.tar.gz'
const url = origin + path

describe('fake-gcs-server release download', () => {
  let agent: MockAgent
  let directory: string
  let archive: string

  beforeEach(async () => {
    agent = new MockAgent()
    agent.disableNetConnect()
    directory = await mkdtemp(join(tmpdir(), 'fake-gcs-download-'))
    archive = join(directory, 'archive')
  })

  afterEach(async () => {
    await agent.close()
    await rm(directory, { recursive: true, force: true })
  })

  it.each([408, 429, 504])('downloads the archive after a transient %i', async status => {
    const release = agent.get(origin)
    release.intercept({ path }).reply(status, 'retry')
    release.intercept({ path }).reply(200, 'archive contents')
    await downloadFakeGcsArchive(url, archive, agent)
    expect(await readFile(archive, 'utf8')).toBe('archive contents')
  })

  it('retries a stalled request with a fresh attempt timeout', async () => {
    const stalled = new AbortController()
    const deadline = new AbortController()
    using timeout = vi
      .spyOn(AbortSignal, 'timeout')
      .mockReturnValueOnce(deadline.signal)
      .mockReturnValueOnce(stalled.signal)
    const release = agent.get(origin)
    release.intercept({ path }).reply(200, 'stale response').delay(100)
    release.intercept({ path }).reply(200, 'archive contents')
    const download = downloadFakeGcsArchive(url, archive, agent)
    stalled.abort(new DOMException('Request timed out', 'TimeoutError'))
    await download
    expect(await readFile(archive, 'utf8')).toBe('archive contents')
    expect(timeout.mock.calls[1]![0]).toBeLessThan(timeout.mock.calls[0]![0])
  })

  it('recovers from a network error', async () => {
    const release = agent.get(origin)
    release.intercept({ path }).replyWithError(new Error('connection reset'))
    release.intercept({ path }).reply(200, 'archive contents')
    await downloadFakeGcsArchive(url, archive, agent)
    expect(await readFile(archive, 'utf8')).toBe('archive contents')
  })

  it('reports the release URL and status after three 503 responses', async () => {
    agent.get(origin).intercept({ path }).reply(503).times(3)
    await expect(downloadFakeGcsArchive(url, archive, agent)).rejects.toThrow(`503 ${url}`)
    agent.assertNoPendingInterceptors()
  })

  it('fails immediately on a 404', async () => {
    agent.get(origin).intercept({ path }).reply(404)
    await expect(downloadFakeGcsArchive(url, archive, agent)).rejects.toThrow(`404 ${url}`)
  })
})
