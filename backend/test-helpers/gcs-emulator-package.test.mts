import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MockAgent } from 'undici'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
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

  it('downloads the archive after a transient 504', async () => {
    const release = agent.get(origin)
    release.intercept({ path }).reply(504, 'gateway timeout')
    release.intercept({ path }).reply(200, 'archive contents')
    await downloadFakeGcsArchive(url, archive, agent)
    expect(await readFile(archive, 'utf8')).toBe('archive contents')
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
