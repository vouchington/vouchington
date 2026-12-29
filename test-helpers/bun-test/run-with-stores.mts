import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import './register-backend-aliases.mts'
import { runWebChild } from './web-child.mts'

// The S3 presigner must use the job's own credentials. Start only the stores,
// with a private history directory for leak checks across isolated files.
const [bun, ...args] = process.argv.slice(2)
if (!bun || process.env.BUN_TEST_AWS_EMULATOR)
  throw new Error('Expected the Bun executable without an AWS emulator')

using history = mkdtempDisposableSync(join(tmpdir(), 'bun-presigner-'))
process.env.BUN_TEST_FORK_LEAK_DIR = history.path
const result = await runWebChild(bun, args, {
  setup: async () => {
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
