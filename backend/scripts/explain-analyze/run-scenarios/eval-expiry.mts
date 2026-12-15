import { expireEvalCases, repairEvalCaseSources } from '@services/evals/deletion'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'

export async function captureEvalExpiry(caseCount: number, pageSize: number) {
  const seededRows = { eval_cases: caseCount }
  registerScenarioContract('eval-case-source-repair', {
    seededRows,
    expectations: [
      {
        kind: 'usesIndexes',
        indexes: ['idx_eval_cases__unmarked'],
        noSort: true,
        maxRows: pageSize,
      },
    ],
  })
  await runAndCapture(
    'eval-case-source-repair',
    () => repairEvalCaseSources(undefined, pageSize),
    undefined,
    'repairEvalCaseSources',
  )
  registerScenarioContract('eval-case-expiry', {
    seededRows,
    expectations: [
      { kind: 'usesIndexes', indexes: ['idx_eval_cases__expiry'], noSort: true, maxRows: pageSize },
    ],
  })
  await runAndCapture('eval-case-expiry', expireEvalCases, undefined, 'expireEvalCases')
}
