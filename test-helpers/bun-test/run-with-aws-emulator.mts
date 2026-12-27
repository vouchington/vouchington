import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { setup, teardown } from '../../backend/test-helpers/vitest.setup.aws-emulator-server.mts'

// Keep emulator provisioning in Node. Bun's test workers share the same private emulator and
// install its CA and credentials in vitest.setup.aws-emulator.mts before test modules load.
const [emulators, bun, ...args] = process.argv.slice(2)
if (!bun || (emulators !== 'aws' && emulators !== 'aws-gcs'))
  throw new Error('Expected the Bun executable and test arguments')
const gcs =
  emulators === 'aws-gcs'
    ? await import('../../backend/test-helpers/vitest.setup.gcs-emulator-server.mts')
    : undefined
try {
  let connection: string | undefined
  await setup({
    provide: (_, value) => {
      connection = JSON.stringify(value)
    },
  })
  if (!connection) throw new Error('AWS Emulator setup did not provide a connection')
  let endpoint: string | undefined
  if (gcs) {
    await gcs.setup({
      provide: (_, value) => {
        endpoint = value.endpoint
      },
    })
    if (!endpoint) throw new Error('GCS emulator setup did not provide an endpoint')
  }
  const child = spawn(bun, args, {
    stdio: 'inherit',
    env: { ...process.env, BUN_TEST_AWS_EMULATOR: connection, BUN_TEST_GCS_ENDPOINT: endpoint },
  })
  await once(child, 'exit')
  process.exitCode = child.exitCode ?? 1
} finally {
  try {
    await gcs?.teardown()
  } finally {
    await teardown()
  }
}
