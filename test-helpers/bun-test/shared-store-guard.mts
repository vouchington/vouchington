import { startSharedLeakAttribution } from '../../backend/test-helpers/vitest.setup.leak-attribution.mts'
import { assertNoRequestQueryProfileViolations } from '../../backend/test-helpers/api/request-query-profile-violations.mts'
import { snapshotFileConfigs } from '../vitest.setup.dynamic-config-isolation.mts'
import { drainFileQueues } from '../vitest.setup.fork-leak-detection.mts'
import { startSharedFileProgress } from './preload.mts'
import { registerSharedFileHooks } from './shared-file-hooks.mts'
import { captureWorkerBaseline } from './worker-attachment-baseline.mts'

// Load last, after intentional workers start. Keep the original baseline across
// files so a leaked attachment can never become part of the allowed set.
const check = await captureWorkerBaseline()
registerSharedFileHooks(file => {
  const finish = startSharedFileProgress(file)
  const restore = snapshotFileConfigs()
  startSharedLeakAttribution(file)
  return async () => {
    try {
      try {
        await check()
      } finally {
        await drainFileQueues()
      }
      assertNoRequestQueryProfileViolations()
    } finally {
      restore()
      finish()
    }
  }
})
