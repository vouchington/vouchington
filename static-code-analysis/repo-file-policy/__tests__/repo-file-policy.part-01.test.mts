import { describe, expect, it } from 'vitest'

import { setupRepoFilePolicyTest } from '../../test-helpers/repo-file-policy-fixtures.mts'

describe('repo-file-policy', () => {
  const { makeRepo, run } = setupRepoFilePolicyTest()

  for (const lifecycleScenarioContract of ['missing', 'untracked'] as const) {
    it(`lets lifecycle-specific fixtures use an ${lifecycleScenarioContract} scenario contract`, async () => {
      const dir = await makeRepo({ lifecycleScenarioContract })

      await expect(run(dir)).rejects.toMatchObject({
        code: 1,
        stdout: expect.stringContaining('lifecycle-scenarios.json: file must be tracked'),
      })
    })
  }
})
