import { matchesGlob } from 'node:path'

import { backendBudgetTestFiles } from '../../test-helpers/vitest-config/backend-data-projects.mts'

// The backend-unit matrix entry reserved for the statement budget project. It is the first one so
// that it is the same entry for every matrix size.
export const BUDGET_SHARD = 1

/** Only backend-unit has a reserved shard; every other job's files are all ordinary. */
export function splitBudgetFiles(job: string, files: readonly string[]) {
  const budget: string[] = []
  const ordinary: string[] = []
  for (const file of files) {
    const isBudget =
      job === 'test-backend-unit' &&
      backendBudgetTestFiles.some(pattern => matchesGlob(file, pattern))
    ;(isBudget ? budget : ordinary).push(file)
  }
  return { budget, ordinary }
}
