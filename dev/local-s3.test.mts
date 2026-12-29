import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchServers } from './herdr-servers.mts'
import { stopServers } from './stop-herdr-servers.mts'
import { createFakeHerdr } from './test-helpers/fake-herdr.mts'
import { describe, it, expect } from 'vitest'
import { assertLocal, clientOptions, relayPath, buckets } from './local-s3.mts'

describe('local S3', () => {
  it.each(['production', 'staging'])('refuses %s in either environment selector', value => {
    expect(() => assertLocal({ NODE_ENV: value, ENVIRONMENT: 'development' })).toThrow(Error)
    expect(() => assertLocal({ NODE_ENV: 'development', ENVIRONMENT: value })).toThrow(Error)
  })

  it('requires an entire loopback configuration before constructing a client', () => {
    const settings = {
      endpoint: 'https://127.0.0.1:9297',
      caPem: 'test',
      accessKeyId: 'test',
      secretAccessKey: 'test',
    }
    expect(clientOptions(settings).forcePathStyle).toBe(true)
    for (const key of Object.keys(settings))
      expect(() => clientOptions({ ...settings, [key]: '' })).toThrow(Error)
    expect(() => clientOptions({ ...settings, endpoint: 'https://s3.amazonaws.com' })).toThrow(
      Error,
    )
  })

  const query =
    '?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=a&X-Amz-Date=b&X-Amz-Expires=60&X-Amz-Credential=c&X-Amz-SignedHeaders=host'
  const upload = `/${buckets.IMAGE_UPLOADS}/folder/image%20one`
  const download = `/${buckets.USER_EXPORTS}/folder/export.zip`
  it('allows only presigned upload PUT and export GET', () => {
    expect(relayPath('PUT', upload + query, 'c')).toBe(true)
    expect(relayPath('GET', download + query, 'c')).toBe(true)
    expect(relayPath('PUT', upload + query, 'different')).toBe(false)
    expect(relayPath('PUT', `${upload + query}&X-Amz-Credential=other`, 'c')).toBe(false)
    expect(relayPath('GET', upload + query, 'c')).toBe(false)
    expect(relayPath('PUT', download + query, 'c')).toBe(false)
    expect(relayPath('POST', upload + query, 'c')).toBe(false)
    expect(relayPath('DELETE', download + query, 'c')).toBe(false)
    expect(relayPath('PUT', upload, 'c')).toBe(false)
  })
  it.each([
    '/other/file',
    '/local-image-uploads-extra/file',
    '/local-image-uploads%2ffile',
    '/local-image-uploads/../other/file',
    '/local-image-uploads/%2e%2e/other/file',
    '/local-image-uploads/a%2fb',
    '/local-image-uploads/a%252fb',
    '/local-image-uploads/a%5Cb',
    '/local-image-uploads/%xx',
    '/local-image-uploads//other',
  ])('rejects %s', path => {
    expect(relayPath('PUT', path + query, 'c')).toBe(false)
  })
  it('reuses a healthy emulator and reconnects dependents after its tab dies', async ({
    onTestFinished,
  }) => {
    const root = await mkdtemp(join(tmpdir(), 'voucha-local-s3-'))
    onTestFinished(() => rm(root, { recursive: true, force: true }))

    await mkdir(join(root, '.local/dev-servers'), { recursive: true })
    await writeFile(join(root, '.local/dev-servers/use-emulator'), '')
    await mkdir(join(root, 'dev'))
    await writeFile(join(root, 'dev/local-s3-control.mts'), '')
    const fake = createFakeHerdr({ root, openWorkspaceId: 'wMain' })
    const log = () => {}
    const launch = () =>
      launchServers({ herdr: fake.herdr, root, focus: false, verbose: false, log })
    launch()
    expect(fake.runs[0]?.command).toBe('./dev/service-window aws-emulator')
    const initial = fake.runs.length
    launch()
    expect(fake.runs).toHaveLength(initial)
    fake.killServer('aws-emulator')
    launch()
    expect(fake.runs.slice(initial).map(run => run.command)).toEqual(
      ['aws-emulator', 'backend', 'worker', 'cloudflare', 'lambdas'].map(
        name => `./dev/service-window ${name}`,
      ),
    )
    stopServers({ herdr: fake.herdr, root, caller: {}, log })
    expect(fake.tabLabels('wMain')).toEqual(['agent'])
  })
})
