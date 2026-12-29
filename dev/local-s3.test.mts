import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { copyFile, mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchServers } from './herdr-servers.mts'
import { stopServers } from './stop-herdr-servers.mts'
import { createFakeHerdr } from './test-helpers/fake-herdr.mts'
import { describe, it, expect } from 'vitest'
import { assertLocal, isOwnerCommand, clientOptions, relayPath, buckets } from './local-s3.mts'

describe('local S3', () => {
  it.each(['production', 'staging'])('refuses %s in either environment selector', value => {
    expect(() => assertLocal({ NODE_ENV: value, ENVIRONMENT: 'development' })).toThrow(Error)
    expect(() => assertLocal({ NODE_ENV: 'development', ENVIRONMENT: value })).toThrow(Error)
  })

  it('recognizes the exact worktree script under another Node but not file viewers', () => {
    const owner = '/other checkout/dev/local-s3-owner.mts'
    const node = '/opt/another node/bin/node'
    expect(isOwnerCommand(node, `${node} --no-warnings ${owner}`, owner)).toBe(true)
    expect(isOwnerCommand(node, `${node}\0${owner}\0`, owner)).toBe(true)
    expect(isOwnerCommand(node, `${node}\0prefix ${owner}\0`, owner)).toBe(false)
    expect(isOwnerCommand('/usr/bin/tail', `tail\0-f\0${owner}\0`, owner)).toBe(false)
    expect(isOwnerCommand('/usr/bin/vim', `vim\0${owner}\0`, owner)).toBe(false)
    expect(isOwnerCommand(node, `${node}\0/elsewhere${owner}\0`, owner)).toBe(false)
    expect(isOwnerCommand(node, `${node}\0${owner}\0extra\0`, owner)).toBe(false)
    expect(isOwnerCommand('tail', `tail -f ${owner}`, owner)).toBe(false)
    expect(isOwnerCommand('/usr/bin/vim', `vim ${owner}`, owner)).toBe(false)
    expect(isOwnerCommand(node, `${node} ${owner} extra`, owner)).toBe(false)
    expect(isOwnerCommand(node, `${node} /elsewhere${owner}`, owner)).toBe(false)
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
  it('points the services at the emulator registry over any developer settings', async ({
    onTestFinished,
  }) => {
    const root = await mkdtemp(join(tmpdir(), 'voucha-local-s3-'))
    onTestFinished(() => rm(root, { recursive: true, force: true }))
    const dev = join(root, 'dev')
    const runtime = join(root, '.local/dev-servers')
    await mkdir(runtime, { recursive: true })
    await mkdir(dev)
    for (const file of ['local-s3.mts', 'local-s3-register.mts']) {
      await copyFile(join(import.meta.dirname, file), join(dev, file))
    }
    const connection = {
      endpoint: 'https://127.0.0.1:9297',
      caPem: 'test',
      accessKeyId: 'test',
      secretAccessKey: 'test',
    }
    const print = () =>
      promisify(execFile)(
        'node',
        [
          '--import',
          join(dev, 'local-s3-register.mts'),
          '-e',
          `const env = Object.entries(process.env).filter(([key]) => key.startsWith('MEDIA_DELIVERY_'))
          const { dynamoDb, cloudFront } = globalThis.vouchaLocalMediaDelivery
          console.log(JSON.stringify({ env: Object.fromEntries(env), clients: [dynamoDb, cloudFront].map(({ endpoint, region }) => ({ endpoint, region })) }))`,
        ],
        {
          timeout: 4000,
          env: {
            PATH: process.env.PATH,
            CF_WORKER_ROUTE: 'https://localhost:8787',
            MEDIA_DELIVERY_REGISTRY_TABLE: 'developer-table',
          },
        },
      )
    await writeFile(join(runtime, 's3.json'), JSON.stringify(connection))
    await expect(print()).rejects.toMatchObject({
      stderr: expect.stringContaining('Incomplete local media delivery connection'),
    })
    await writeFile(
      join(runtime, 's3.json'),
      JSON.stringify({ ...connection, mediaDistributionId: 'LOCALDISTRIBUTION' }),
    )
    expect(JSON.parse((await print()).stdout)).toEqual({
      env: {
        MEDIA_DELIVERY_REGISTRY_PUBLICATION_ENABLED: 'true',
        MEDIA_DELIVERY_REGISTRY_TABLE: 'local-media-delivery-registry',
        MEDIA_DELIVERY_REGISTRY_REGION: 'us-east-1',
        MEDIA_DELIVERY_CLOUDFRONT_DISTRIBUTION_ID: 'LOCALDISTRIBUTION',
      },
      clients: [
        { endpoint: connection.endpoint, region: 'us-east-1' },
        { endpoint: connection.endpoint, region: 'us-west-2' },
      ],
    })
  })
  it('waits for the owner before a PID exists and reports its startup failure', async ({
    onTestFinished,
  }) => {
    const root = await mkdtemp(join(tmpdir(), 'voucha-local-s3-'))
    onTestFinished(() => rm(root, { recursive: true, force: true }))
    const dev = join(root, 'dev')
    const runtime = join(root, '.local/dev-servers')
    await mkdir(runtime, { recursive: true })
    await mkdir(dev)
    for (const file of ['local-s3.mts', 'local-s3-control.mts']) {
      await copyFile(join(import.meta.dirname, file), join(dev, file))
    }
    await writeFile(
      join(dev, 'local-s3-owner.mts'),
      "process.send('starting AWS Emulator', () => process.exit(17))",
    )
    const run = (action: string) =>
      promisify(execFile)('node', [join(dev, 'local-s3-control.mts'), action], {
        timeout: 4000,
        env: { PATH: process.env.PATH },
      })
    const failed = { stderr: expect.stringContaining('starting AWS Emulator (exit 17)') }
    await Promise.all([
      expect(run('wait')).rejects.toMatchObject(failed),
      expect(run('start')).rejects.toMatchObject(failed),
    ])
    await run('stop')
    // A live but unrelated PID must neither count as ready nor block stop.
    await writeFile(join(runtime, 's3.pid'), String(process.pid))
    await writeFile(join(runtime, 's3.json'), '{}')
    await run('stop')
    await writeFile(
      join(dev, 'local-s3-owner.mts'),
      `
      import { existsSync, writeFileSync, rmSync } from 'node:fs'
      import { connectionFile, runtimeDir } from './local-s3.mts'
      writeFileSync(connectionFile, '{}')
      process.send('serving local S3')
      const timer = setInterval(() => {
        if (existsSync(runtimeDir + '/s3.stop')) {
          clearInterval(timer)
          rmSync(connectionFile)
          process.disconnect()
        }
      }, 25)
      process.on('disconnect', () => process.exit(0))
    `,
    )
    const start = run('start')
    try {
      await expect(run('wait')).resolves.toMatchObject({ stderr: '' })
    } finally {
      await run('stop')
      await start
    }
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
    let interrupt = false
    const herdr: typeof fake.herdr = args => {
      if (interrupt && args.at(-1) === './dev/service-window worker') throw new Error('interrupted')
      return fake.herdr(args)
    }
    const launch = () => launchServers({ herdr, root, focus: false, verbose: false, log })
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
    fake.killServer('aws-emulator')
    interrupt = true
    expect(launch).toThrow('interrupted')
    interrupt = false
    const interrupted = fake.runs.length
    launch()
    expect(fake.runs.slice(interrupted).map(run => run.command)).toEqual(
      ['backend', 'worker', 'cloudflare', 'lambdas'].map(name => `./dev/service-window ${name}`),
    )
    const recovered = fake.runs.length
    launch()
    expect(fake.runs).toHaveLength(recovered)
    stopServers({ herdr: fake.herdr, root, caller: {}, log })
    expect(fake.tabLabels('wMain')).toEqual(['agent'])
  })
})
