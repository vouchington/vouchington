import { loadEvalJobActor } from '../../../services/evals/authorization.mts'
import { recordEvalRun } from '../../../services/evals/runs.mts'
import { beginTransaction, write, type QueryExecutor } from '@data-stores/psql'

export async function retainedEvalAttempts(caseId: string, query: QueryExecutor = write) {
  const { rowCount } = await query(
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

export function insertEvalSetAtId(id: string, classifierId: string, actorId: string) {
  return write(
    `/* insertEvalSetAtId */
     INSERT INTO eval_sets (id, classifier_id, grader_kind, created_by_id)
     VALUES ($1, $2, 'classifier', $3)`,
    [id, classifierId, actorId],
  )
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

type RunInput = Parameters<typeof recordEvalRun>[1]
export async function completedRun(
  userId: string,
  evalSetId: string,
  cases: RunInput['planned_cases'],
  arms: RunInput['arms'],
  scores: {
    eval_case_id: string
    prompt_version_id: string
    candidate_scores: Record<string, number>
  }[],
) {
  return recordEvalRun(
    await loadEvalJobActor(userId),
    {
      eval_set_id: evalSetId,
      is_complete_suite: true,
      planned_cases: cases,
      attempts_per_arm: 1,
      status: 'completed',
      byo_key_id: null,
      agent_cost_microunits: 0,
      judge_cost_microunits: 0,
      arms,
    },
    scores.map(s => ({
      ...s,
      attempt_number: 1,
      passed: true,
      error_kind: null,
      raw_output: null,
      grader_detail: {},
      cost_microunits: 0,
    })),
  )
}

export async function evalActorWrites(actor: string) {
  const { rows } = await write<{ created: boolean; added: boolean; requested: boolean }>(
    `/* evalActorWrites */
     SELECT EXISTS (SELECT FROM eval_sets WHERE created_by_id = $1) AS created,
       EXISTS (SELECT FROM eval_cases WHERE added_by_id = $1) AS added,
       EXISTS (SELECT FROM eval_runs WHERE requested_by_id = $1) AS requested`,
    [actor],
  )
  return rows[0]
}
