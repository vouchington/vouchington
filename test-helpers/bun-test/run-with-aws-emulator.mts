import { setup, teardown } from '../../backend/test-helpers/vitest.setup.aws-emulator-server.mts'
import { runWebChild } from './web-child.mts'

// Store setup still needs Node module hooks. Bun's test workers share the same private emulator and
// install its CA and credentials in vitest.setup.aws-emulator.mts before test modules load.
export async function setupServices(emulators: string) {
  const gcs =
    emulators === 'aws-gcs'
      ? await import('../../backend/test-helpers/vitest.setup.gcs-emulator-server.mts')
      : undefined
  if (emulators === 'stores-aws') await import('./register-backend-aliases.mts')
  const stores =
    emulators === 'stores-aws' ? await import('../vitest.setup.data-stores.mts') : undefined

  async function closeServices() {
    try {
      await gcs?.teardown()
    } finally {
      try {
        await teardown()
      } finally {
        await stores?.teardown()
      }
    }
  }

  try {
    await stores?.setup()
    let connection: string | undefined
    await setup({
      provide: (_, value) => {
        connection = JSON.stringify(value)
      },
    })
    if (!connection) throw new Error('AWS Emulator setup did not provide a connection')
    process.env.BUN_TEST_AWS_EMULATOR = connection
    if (gcs) {
      let endpoint: string | undefined
      await gcs.setup({
        provide: (_, value) => {
          endpoint = value.endpoint
        },
      })
      if (!endpoint) throw new Error('GCS emulator setup did not provide an endpoint')
      process.env.BUN_TEST_GCS_ENDPOINT = endpoint
    } else {
      Reflect.deleteProperty(process.env, 'BUN_TEST_GCS_ENDPOINT')
    }
    return closeServices
  } catch (err) {
    await closeServices()
    throw err
  }
}

if (import.meta.main) {
  const [emulators, bun, ...args] = process.argv.slice(2)
  if (!bun || !['aws', 'aws-gcs', 'stores-aws'].includes(emulators))
    throw new Error('Expected the Bun executable and test arguments')

  const result = await runWebChild(bun, args, { setup: () => setupServices(emulators) })
  process.exitCode = result.status
}
