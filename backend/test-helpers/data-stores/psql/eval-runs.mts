import { beginTransaction, write } from '@data-stores/psql'

export async function retainedEvalAttempts(caseId: string) {
  const { rowCount } = await write(
    '/* retainedEvalAttempts */ SELECT id FROM eval_attempts WHERE eval_case_id = $1 LIMIT 4',
    [caseId],
  )
  return rowCount
}

export function editEvalCost(runId: string) {
  return write('/* editEvalCost */ UPDATE eval_runs SET agent_cost_microunits = 0 WHERE id = $1', [
    runId,
  ])
}

export function editEvalVerdict(caseId: string) {
  return write(
    '/* editEvalVerdict */ UPDATE eval_attempts SET has_passed = false WHERE eval_case_id = $1',
    [caseId],
  )
}

export function removeEvalSet(evalSetId: string) {
  return write('/* removeEvalSet */ DELETE FROM eval_sets WHERE id = $1', [evalSetId])
}

export function overlapEvalSample(
  setId: string,
  replace: () => Promise<unknown>,
): typeof beginTransaction {
  return async options => {
    const transaction = await beginTransaction(options)
    try {
      await transaction('/* overlapEvalSample */ SELECT id FROM eval_sets WHERE id=$1', [setId])
      await replace()
      return transaction
    } catch (err) {
      await transaction.rollback()
      throw err
    }
  }
}
