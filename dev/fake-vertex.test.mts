import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { describe, expect, it, onTestFinished } from 'vitest'
import { apiEgressProxyTransport } from '../backend/modules/api-egress-proxy/index.mts'
import {
  hasS3Credentials,
  hasSESCredentials,
  hasSqsCredentials,
} from '../backend/modules/aws/credentials.mts'
import { federationCredentialsProvider } from '../backend/modules/aws/federation-credentials.mts'
import {
  EMBEDDING_DIMENSION,
  GEMINI_EMBEDDING_2_MODEL_ID,
} from '../backend/services/embeddings/config.mts'
import { createEmbedding } from '../backend/services/embeddings/single/request.mts'
import { assertVertexEnvironment } from '../backend/modules/vertex/index.mts'
import {
  downloadGcsObject,
  listGcsOutputs,
  uploadGcsFile,
  uploadGcsImage,
} from '../backend/services/embeddings-batch/gcs.mts'
import {
  createVertexBatch,
  findVertexBatch,
  retrieveVertexBatch,
  stopVertexBatch,
} from '../backend/services/embeddings-batch/provider.mts'
import { parseBatchResult } from '../backend/services/embeddings-batch/result-parser.mts'
import {
  hasConfiguredVertexEnvironment,
  installFakeVertex,
  installFakeVertexIfUnconfigured,
  isFakeVertexForbidden,
} from './fake-vertex.mts'

const execFileAsync = promisify(execFile)
const repoRoot = fileURLToPath(new URL('..', import.meta.url))
const registerModule = fileURLToPath(new URL('./fake-vertex-register.mts', import.meta.url))
const serviceWindowPath = fileURLToPath(new URL('./service-window', import.meta.url))

function cleanBaseEnv(overrides: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env }
  for (const key of Object.keys(env)) {
    if (key.startsWith('VERTEX_')) Reflect.deleteProperty(env, key)
  }
  Reflect.deleteProperty(env, 'ENVIRONMENT')
  env.NODE_ENV = 'development'
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) Reflect.deleteProperty(env, key)
    else env[key] = value
  }
  return env
}

describe('dev fake Vertex', () => {
  it.each([
    { NODE_ENV: 'production', ENVIRONMENT: undefined, expected: true },
    { NODE_ENV: 'staging', ENVIRONMENT: undefined, expected: true },
    { NODE_ENV: 'development', ENVIRONMENT: 'staging', expected: true },
    { NODE_ENV: 'development', ENVIRONMENT: 'production', expected: true },
    { NODE_ENV: 'test', ENVIRONMENT: 'production', expected: true },
    { NODE_ENV: 'development', ENVIRONMENT: 'development', expected: false },
    { NODE_ENV: 'test', ENVIRONMENT: undefined, expected: false },
    { NODE_ENV: undefined, ENVIRONMENT: undefined, expected: false },
  ])(
    'isFakeVertexForbidden($NODE_ENV / $ENVIRONMENT) === $expected',
    ({ NODE_ENV, ENVIRONMENT, expected }) => {
      expect(isFakeVertexForbidden({ NODE_ENV, ENVIRONMENT })).toBe(expected)
    },
  )

  it.each([
    { label: 'NODE_ENV=production', env: { NODE_ENV: 'production', ENVIRONMENT: 'development' } },
    { label: 'ENVIRONMENT=staging', env: { NODE_ENV: 'development', ENVIRONMENT: 'staging' } },
    {
      label: 'ENVIRONMENT=production',
      env: { NODE_ENV: 'development', ENVIRONMENT: 'production' },
    },
  ])('refuses to activate when $label', ({ env }) => {
    const targetEnv = cleanBaseEnv(env)
    const originalGetRoutedFetch = apiEgressProxyTransport.getRoutedFetch

    expect(() => installFakeVertex(targetEnv)).toThrow(/deployed environment/i)
    expect(installFakeVertexIfUnconfigured(targetEnv)).toBeNull()
    expect(targetEnv.VERTEX_PROJECT_ID).toBeUndefined()
    expect(apiEgressProxyTransport.getRoutedFetch).toBe(originalGetRoutedFetch)
  })

  it('skips installation when any VERTEX_* env var is already set', () => {
    expect(hasConfiguredVertexEnvironment({ VERTEX_BATCH_BUCKET: 'real-bucket' })).toBe(true)
    const env = cleanBaseEnv({ VERTEX_PROJECT_ID: 'real-dev-project' })
    expect(installFakeVertexIfUnconfigured(env)).toBeNull()
    expect(env.VERTEX_BATCH_BUCKET).toBeUndefined()
  })

  it('leaves AWS_* credential env vars and AWS_PROFILE untouched for SES, SQS, and S3', async () => {
    const env = cleanBaseEnv({
      AWS_ACCESS_KEY_ID: undefined,
      AWS_SECRET_ACCESS_KEY: undefined,
      AWS_SESSION_TOKEN: undefined,
      AWS_PROFILE: 'local-dev-profile',
      AWS_DEFAULT_PROFILE: 'local-default-profile',
    })
    const originalGetCredentials = federationCredentialsProvider.getCredentials
    const restore = installFakeVertexIfUnconfigured(env)
    expect(restore).not.toBeNull()
    onTestFinished(() => restore?.())

    expect(hasSESCredentials(env)).toBe(false)
    expect(hasSqsCredentials(env)).toBe(false)
    expect(hasS3Credentials(env)).toBe(false)
    expect(env.AWS_ACCESS_KEY_ID).toBeUndefined()
    expect(env.AWS_SECRET_ACCESS_KEY).toBeUndefined()
    expect(env.AWS_PROFILE).toBe('local-dev-profile')
    expect(env.AWS_DEFAULT_PROFILE).toBe('local-default-profile')
    await expect(federationCredentialsProvider.getCredentials()).resolves.toEqual({
      accessKeyId: 'local-fake-federation-access-key-id',
      secretAccessKey: 'local-fake-federation-secret-access-key',
    })

    restore?.()
    expect(federationCredentialsProvider.getCredentials).toBe(originalGetCredentials)
  })

  it('answers online embeddings deterministically and restores env and transport', async () => {
    const originalGetRoutedFetch = apiEgressProxyTransport.getRoutedFetch
    const targetEnv = cleanBaseEnv()
    const restoreTarget = installFakeVertexIfUnconfigured(targetEnv)
    expect(restoreTarget).not.toBeNull()
    onTestFinished(() => restoreTarget?.())

    const restoreProcess = installFakeVertex(process.env)
    onTestFinished(restoreProcess)

    expect(() => assertVertexEnvironment()).not.toThrow()
    const first = await createEmbedding('local QA search query', { entityType: 'search' })
    const second = await createEmbedding('local QA search query', { entityType: 'search' })

    expect(first.embedding).toHaveLength(EMBEDDING_DIMENSION)
    expect(first.embedding).toEqual(second.embedding)

    apiEgressProxyTransport.setRoutingResolver(() => true)
    onTestFinished(() => apiEgressProxyTransport.setRoutingResolver(undefined))
    await expect(
      apiEgressProxyTransport.getRoutedFetch('stripe_enabled')('https://api.stripe.com/v1/charges'),
    ).rejects.toThrow('API_EGRESS_PROXY_URL is required')
    apiEgressProxyTransport.setRoutingResolver(undefined)

    restoreProcess()
    restoreTarget?.()
    expect(apiEgressProxyTransport.getRoutedFetch).toBe(originalGetRoutedFetch)
  })

  it('handles full GCS upload, Vertex batch creation, polling, download replay, and cancel', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'voucha-fake-vertex-'))
    onTestFinished(() => rm(dir, { recursive: true, force: true }))
    const inputPath = join(dir, 'input.jsonl')
    const manifestPath = join(dir, 'manifest.csv')
    await writeFile(
      inputPath,
      `${JSON.stringify({ key: 'topic:t-1', request: { content: { parts: [{ text: 'hello' }] } } })}\n`,
    )
    await writeFile(manifestPath, `t-1,${'a'.repeat(64)}\n`)

    const restore = installFakeVertex(process.env)
    onTestFinished(restore)
    expect(() => assertVertexEnvironment()).not.toThrow()

    await uploadGcsFile(inputPath, 'gemini-embeddings/b1/input.jsonl')
    await uploadGcsFile(manifestPath, 'gemini-embeddings/b1/manifest.csv')
    await uploadGcsImage(
      Buffer.from('fake-png-bytes'),
      'gemini-embeddings/b1/images/img.png',
      'image/png',
    )

    const created = await createVertexBatch(
      'b1',
      `gs://${process.env.VERTEX_BATCH_BUCKET}/gemini-embeddings/b1/input.jsonl`,
      `gs://${process.env.VERTEX_BATCH_BUCKET}/gemini-embeddings/b1/output/`,
      GEMINI_EMBEDDING_2_MODEL_ID,
    )
    expect(created.state).toBe('JOB_STATE_PENDING')

    const found = await findVertexBatch('b1')
    expect(found?.name).toBe(created.name)
    expect(found?.state).toBe('JOB_STATE_SUCCEEDED')

    const polled = await retrieveVertexBatch(created.name)
    expect(polled.state).toBe('JOB_STATE_SUCCEEDED')

    const missing = await retrieveVertexBatch(
      `projects/${process.env.VERTEX_PROJECT_ID}/locations/us/batchPredictionJobs/unknown-after-restart`,
    )
    expect(missing.state).toBe('JOB_STATE_FAILED')

    const listing = await listGcsOutputs('gemini-embeddings/b1/output/')
    const items = listing.objects as Array<{ name: string; generation: string; size: string }>
    expect(items).toHaveLength(1)
    expect(items[0]?.name).toBe('gemini-embeddings/b1/output/predictions.jsonl')

    const firstRead = await (
      await downloadGcsObject(items[0]!.name, undefined, items[0]!.generation)
    ).text()
    const secondRead = await (
      await downloadGcsObject(items[0]!.name, undefined, items[0]!.generation)
    ).text()
    expect(firstRead).toBe(secondRead)

    const parsed = parseBatchResult(JSON.parse(firstRead.trim()))
    expect(parsed?.entityType).toBe('topic')
    expect(parsed?.entityId).toBe('t-1')
    expect(parsed?.embedding).toHaveLength(EMBEDDING_DIMENSION)

    await stopVertexBatch(created.name)
    expect((await retrieveVertexBatch(created.name)).state).toBe('JOB_STATE_CANCELLED')
  })

  it('preloads fake Vertex only in non-deployed unconfigured processes and wires dev/service-window', async () => {
    const probe = `import { assertVertexEnvironment } from './backend/modules/vertex/index.mts';
try { assertVertexEnvironment(); console.log('ok:' + process.env.VERTEX_PROJECT_ID) }
catch (err) { console.log('err:' + err.message) }`

    const [localOut, deployedOut, optedInOut, serviceWindow] = await Promise.all([
      execFileAsync('node', ['--import', registerModule, '--input-type=module', '-e', probe], {
        cwd: repoRoot,
        env: cleanBaseEnv(),
      }),
      execFileAsync('node', ['--import', registerModule, '--input-type=module', '-e', probe], {
        cwd: repoRoot,
        env: cleanBaseEnv({ ENVIRONMENT: 'staging' }),
      }),
      execFileAsync('node', ['--import', registerModule, '--input-type=module', '-e', probe], {
        cwd: repoRoot,
        env: cleanBaseEnv({ VERTEX_PROJECT_ID: 'real-dev-project' }),
      }),
      readFile(serviceWindowPath, 'utf8'),
    ])

    expect(localOut.stdout.trim()).toBe('ok:local-fake-vertex')
    expect(deployedOut.stdout.trim()).toMatch(/^err:VERTEX_LOCATION is required/)
    expect(optedInOut.stdout.trim()).toMatch(/^err:VERTEX_LOCATION is required/)
    expect(serviceWindow).toContain(
      'exec node --watch --import "$REPO_ROOT/dev/fake-vertex-register.mts" "$REPO_ROOT/backend/entrypoints/worker-cpu/serve.mts"',
    )
    expect(serviceWindow).toContain(
      'exec node --watch --import "$REPO_ROOT/dev/fake-vertex-register.mts" "$REPO_ROOT/backend/entrypoints/api/serve.mts"',
    )
  })
})
