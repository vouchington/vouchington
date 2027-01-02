import { createRequire } from 'node:module'
import { vi } from 'vitest'
import { trustAwsEmulatorCertificate } from '@vouchington/aws/testing'
import { testAwsConnection } from './aws-emulator-connection.mts'
import { trackAwsEmulatorAgents } from './aws-emulator-idle-sockets.mts'

// Every AWS SDK client in a test talks to the AWS Emulator started by
// `vitest.setup.aws-emulator-server.mts`: requests, signatures, presigned URLs and stored state are
// real. Credentialed projects that call real AWS do not load this file.
const emulator = testAwsConnection()
if (!emulator) {
  throw new Error(
    'AWS Emulator connection missing: add ./backend/test-helpers/vitest.setup.aws-emulator-server.mts to this project globalSetup',
  )
}

trustAwsEmulatorCertificate(emulator.caPem)
// Only the Bun fork leak check reads these.
if (process.versions.bun) trackAwsEmulatorAgents(emulator.endpoint)
process.env.AWS_ENDPOINT_URL = emulator.endpoint
// A sourced local web environment pins S3 separately, ahead of the global endpoint.
if (process.env.LOCAL_S3 === 'emulator') process.env.AWS_ENDPOINT_URL_S3 = emulator.endpoint
// The default credential chain would otherwise dial the EC2 metadata service.
process.env.AWS_EC2_METADATA_DISABLED = 'true'
// Profiles override environment credentials in the default chain; keep every client on emulator keys.
process.env.AWS_PROFILE = ''
process.env.AWS_DEFAULT_PROFILE = ''
// Each client reads its own credential tuple before the shared one. Every tuple names the
// emulator's keys, so a real key in the environment can never be paired with the emulator.
for (const prefix of ['', 'ATHENA_', 'S3_', 'SES_', 'SQS_', 'FIREHOSE_']) {
  process.env[`${prefix}AWS_ACCESS_KEY_ID`] = emulator.accessKeyId
  process.env[`${prefix}AWS_SECRET_ACCESS_KEY`] = emulator.secretAccessKey
  process.env[`${prefix}AWS_SESSION_TOKEN`] = ''
}

// The SDK rejects dual-stack endpoints combined with a custom endpoint. Production clients opt
// into dual-stack through these shared constants; tests address the emulator's single endpoint.
// The package resolves only from its owning workspace, so the override names that exact file.
const awsPackage = createRequire(new URL('../modules/aws/package.json', import.meta.url))
vi.doMock(awsPackage.resolve('@vouchington/aws/request-handler'), async importOriginal => {
  const actual = await importOriginal<typeof import('@vouchington/aws/request-handler')>()
  // Match the S3 fixture client. Keep sequential requests warm without retaining
  // a whole burst of idle connections in each application client between tests.
  const createAwsRequestHandler: typeof actual.createAwsRequestHandler = overrides =>
    actual.createAwsRequestHandler({
      httpAgent: { maxFreeSockets: 1 },
      httpsAgent: { maxFreeSockets: 1 },
      ...overrides,
    })
  return {
    ...actual,
    createAwsRequestHandler,
    AWS_DUALSTACK_CLIENT_CONFIG: { useDualstackEndpoint: false },
  }
})
// Service presets spread the dual-stack constant internally, so each one is overridden too.
for (const [subpath, presetName] of [
  ['sqs', 'SQS_CLIENT_CONFIG'],
  ['ses', 'SES_CLIENT_CONFIG'],
] as const) {
  vi.doMock(awsPackage.resolve(`@vouchington/aws/${subpath}`), async importOriginal => {
    const actual = await importOriginal<Record<string, object>>()
    return { ...actual, [presetName]: { ...actual[presetName], useDualstackEndpoint: false } }
  })
}
