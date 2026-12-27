import '../../../test-helpers/bun-test/register-backend-aliases.mts'
import { runWebChild } from '../../../test-helpers/bun-test/web-child.mts'

const [bun, ...args] = process.argv.slice(2)
if (!bun) throw new Error('Expected Bun executable and test arguments')

const result = await runWebChild(bun, args, {
  setup: async () => {
    const { default: setup } = await import('./global-setup.mts')
    return setup()
  },
})
process.exitCode = result.status
