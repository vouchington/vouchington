import { CreateBucketCommand, S3Client } from '@aws-sdk/client-s3'
import {
  trustAwsEmulatorCertificate,
  type AwsEmulatorConnection,
  type RunningAwsEmulator,
} from '@vouchington/aws/testing'
import { startVouchaAwsEmulator } from './aws-emulator.mts'
import { provisionAnalyticsFirehose } from './aws-emulator-firehose.mts'
import {
  MEDIA_DELIVERY_DISTRIBUTION_COMMENT,
  MEDIA_DELIVERY_REGISTRY_TEST_TABLE,
  provisionMediaDeliveryEdge,
} from './aws-emulator-media-delivery.mts'
import { testS3BucketNames } from './s3-test-environment.mts'

declare module 'vitest' {
  export interface ProvidedContext {
    awsEmulator: AwsEmulatorConnection
  }
}

// Every project in one Vitest process shares one emulator: each project runs this global setup,
// and a second emulator would only cost startup time and memory.
type SharedEmulator = {
  started: Promise<RunningAwsEmulator>
  users: number
  // Aborted on teardown so a download still running when Vitest closes ends with it.
  cancel: AbortController
}
const sharedKey = Symbol.for('voucha.test.awsEmulator')
const shared = globalThis as typeof globalThis & { [sharedKey]?: SharedEmulator }

export async function setup({
  provide,
}: {
  provide: (key: 'awsEmulator', value: AwsEmulatorConnection) => void
}): Promise<void> {
  if (shared[sharedKey] === undefined) {
    const cancel = new AbortController()
    shared[sharedKey] = { started: startAndProvision(cancel.signal), users: 0, cancel }
  }
  const entry = shared[sharedKey]
  entry.users += 1
  const { stop: _stop, ...connection } = await entry.started
  provide('awsEmulator', connection)
}

export async function teardown(): Promise<void> {
  const entry = shared[sharedKey]
  if (!entry) return
  entry.users -= 1
  if (entry.users > 0) return
  shared[sharedKey] = undefined
  entry.cancel.abort(new Error('AWS Emulator setup cancelled by teardown'))
  // A start that failed was reported by startAndProvision and failed the run through setup.
  const emulator = await entry.started.catch(() => undefined)
  await emulator?.stop()
}

async function startAndProvision(cancel: AbortSignal): Promise<RunningAwsEmulator> {
  // Vitest reports a failed global setup as "No test files found" and a close error, so the cause
  // is written here, once for the shared start, where the job log shows it.
  const emulator = await startVouchaAwsEmulator(cancel).catch((err: unknown) => {
    if (!cancel.aborted) process.stderr.write(`[aws-emulator] setup failed: ${String(err)}\n`)
    throw err
  })
  try {
    trustAwsEmulatorCertificate(emulator.caPem)
    const client = new S3Client({
      endpoint: emulator.endpoint,
      region: emulator.region,
      credentials: { accessKeyId: emulator.accessKeyId, secretAccessKey: emulator.secretAccessKey },
    })
    // The application reads fixed bucket names from the environment, so they exist before any
    // test runs. Tests isolate their objects with unique keys, never by sharing cleanup.
    try {
      await Promise.all(
        testS3BucketNames().map(Bucket => client.send(new CreateBucketCommand({ Bucket }))),
      )
    } finally {
      client.destroy()
    }
    await provisionAnalyticsFirehose(emulator)
    await provisionMediaDeliveryEdge(emulator, {
      tableName: MEDIA_DELIVERY_REGISTRY_TEST_TABLE,
      distributionComment: MEDIA_DELIVERY_DISTRIBUTION_COMMENT,
    })
    return emulator
  } catch (err) {
    await emulator.stop()
    throw err
  }
}
