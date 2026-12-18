import { write } from '@data-stores/psql'
import assert from 'http-assert'
import { authorizeEvalSet, type EvalActor } from './authorization.mts'
import { validateStoryChoiceExpected, type FrozenCandidateSnapshot } from './freeze-candidates.mts'

/** Update a frozen case's expected labels, validating against its captured candidate slate. */
export async function updateEvalCaseExpectedLabels(
  actor: EvalActor,
  evalSetId: string,
  caseId: string,
  expectedLabels: readonly string[],
) {
  const set = await authorizeEvalSet(actor, evalSetId)
  assert(!set.archived_at, 404, 'Eval set unavailable')
  const { rows } = await write<{ candidate_snapshot: FrozenCandidateSnapshot }>(
    `/* evalCaseCandidatesForLabelEdit */
     SELECT candidate_snapshot FROM eval_cases WHERE eval_set_id = $1 AND id = $2 AND archived_at IS NULL`,
    [evalSetId, caseId],
  )
  const row = rows[0]
  assert(row, 404, 'Eval case unavailable')
  const candidateKeys = new Set(row.candidate_snapshot.map(c => c.key))
  if (set.grader_kind === 'story_choice') {
    validateStoryChoiceExpected(expectedLabels, candidateKeys)
  } else if (set.grader_kind === 'topics') {
    const blocked = new Set<string>()
    for (const c of row.candidate_snapshot) {
      if (c.topicRole === 'acceptable' || c.topicRole === 'forbidden') blocked.add(c.key)
    }
    assert(
      new Set(expectedLabels).size === expectedLabels.length &&
        expectedLabels.every(key => candidateKeys.has(key) && !blocked.has(key)),
      400,
      'Topic labels must be disjoint candidate IDs',
    )
  }
  const { rowCount } = await write(
    `/* updateEvalCaseExpectedLabels */
     UPDATE eval_cases SET expected_labels = $3 WHERE eval_set_id = $1 AND id = $2 AND archived_at IS NULL`,
    [evalSetId, caseId, expectedLabels],
  )
  assert(rowCount, 404, 'Eval case unavailable')
}
