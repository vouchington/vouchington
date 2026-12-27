import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { setup, teardown } from '../../backend/test-helpers/vitest.setup.aws-emulator-server.mts'

// Keep emulator provisioning in Node. Bun's test workers share the same private emulator and
// install its CA and credentials in vitest.setup.aws-emulator.mts before test modules load.
const [bun, ...args] = process.argv.slice(2)
if (!bun) throw new Error('Expected the Bun executable and test arguments')
try {
  let connection: string | undefined
  await setup({
    provide: (_, value) => {
      connection = JSON.stringify(value)
    },
  })
  if (!connection) throw new Error('AWS Emulator setup did not provide a connection')
  const child = spawn(bun, args, {
    stdio: 'inherit',
    env: { ...process.env, BUN_TEST_AWS_EMULATOR: connection },
  })
  await once(child, 'exit')
  process.exitCode = child.exitCode ?? 1
} finally {
  await teardown()
}
