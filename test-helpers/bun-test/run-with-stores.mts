import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import './register-backend-aliases.mts'
import { runWebChild } from './web-child.mts'

// Only the S3 presigner uses real AWS. Model providers use their own live
// credentials but must send all AWS traffic to the private emulator.
const [aws, bun, ...args] = process.argv.slice(2)
if (!bun || (aws !== 'real' && aws !== 'emulated') || process.env.BUN_TEST_AWS_EMULATOR)
  throw new Error('Expected an explicit AWS mode and no inherited AWS emulator')

using history = mkdtempDisposableSync(join(tmpdir(), 'bun-credentialed-'))
process.env.BUN_TEST_FORK_LEAK_DIR = history.path
const result = await runWebChild(bun, args, {
  setup: async () => {
    if (aws === 'emulated') {
      const { setupServices } = await import('./run-with-aws-emulator.mts')
      return setupServices('stores-aws')
    }
    const stores = await import('../vitest.setup.data-stores.mts')
    try {
      await stores.setup()
    } catch (err) {
      await stores.teardown()
      throw err
    }
    return () => stores.teardown()
  },
})
process.exitCode = result.status
