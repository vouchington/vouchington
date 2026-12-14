import { write, beginTransaction } from '@data-stores/psql'
import assert from 'http-assert'
import createHttpError from 'http-errors'
import { authorizeEvalScope, authorizeEvalSet } from './authorization.mts'
import { getEvalConfig } from './config.mts'
import { evalPage, evalPageSize } from './pagination.mts'
import { readSlotTarget } from './community-slot-inventory.mts'
import { moderatorEvalsEnabled } from './moderator-evals-config.mts'
import { listPersonalKeys } from './provider-keys.mts'
import { createEvalSet } from './cases.mts'
import { updateEvalSetPrecisionFloor } from './precision-floor.mts'
import type { PlannedCase } from './run-types.mts'

export async function listEvalSets(actor: string, community: string | null, before?: string) {
  const administrator = await authorizeEvalScope(actor, community)
  const limit = evalPageSize()
  const { rows } = await write<{
    id: string
    classifier: string
    created_at: Date
    prompt_id: string | null
    precision_floor: number
    personal_allowed: boolean
    has_cases: boolean
    can_calibrate: boolean
    versions: { id: string; created_at: string }[]
  }>(
    `/* listEvalSets */
 SELECT s.id,s.created_at,c.slug AS classifier,p.id AS prompt_id,s.precision_floor,
 (s.community_id IS NULL AND c.candidate_kind IN ('topic','story')) AS can_calibrate,
 ARRAY(SELECT jsonb_build_object('id',v.id,'created_at',v.created_at) FROM classifier_prompt_versions v WHERE v.classifier_id=c.id AND v.deleted_at IS NULL AND v.activated_at IS NULL AND s.community_id IS NULL ORDER BY v.id DESC LIMIT 10) AS versions,
 EXISTS(SELECT FROM eval_cases e WHERE e.eval_set_id=s.id AND e.archived_at IS NULL) AS has_cases,
 NOT EXISTS(SELECT FROM eval_cases e WHERE e.eval_set_id=s.id AND e.archived_at IS NULL AND e.source_visibility NOT IN ('public','custom')) AS personal_allowed
 FROM eval_sets s JOIN classifiers c ON c.id=s.classifier_id
 LEFT JOIN classifier_prompt_versions p ON p.classifier_id=c.id AND p.activated_at IS NOT NULL AND p.deactivated_at IS NULL AND p.deleted_at IS NULL
 WHERE (s.community_id=$1 OR ($1::uuid IS NULL AND s.community_id IS NULL)) AND s.archived_at IS NULL
 AND s.grader_kind='classifier' AND s.id<$2 AND c.deleted_at IS NULL ORDER BY s.id DESC LIMIT $3`,
    [community, before ?? 'ffffffff-ffff-ffff-ffff-ffffffffffff', limit + 1],
  )
  const limited = community !== null && !administrator
  const slot =
    !limited ||
    (moderatorEvalsEnabled() &&
      (await readSlotTarget({ query: write, communityId: community })).active)
  const quota =
    limited &&
    (
      await write(
        `/* evalFullRunUsage */ SELECT position FROM eval_quota_charges WHERE community_id=$1 AND eval_case_id IS NULL ORDER BY position LIMIT $2`,
        [community, getEvalConfig().fullRunsPerCommunity],
      )
    ).rows.length >= getEvalConfig().fullRunsPerCommunity
  const keys = community && moderatorEvalsEnabled() ? await listPersonalKeys(actor) : []
  return { ...evalPage(rows, limit), administrator, slot, quota, keys }
}

export async function createClassifierSet(actor: string, communityId: string | null, slug: string) {
  return createEvalSet(actor, {
    communityId,
    classifierSlug: communityId ? 'community-moderation' : slug,
    graderKind: 'classifier',
  })
}

export async function editSet(actor: string, id: string, floor: number | null) {
  if (floor !== null) return updateEvalSetPrecisionFloor(actor, id, floor)
  await authorizeEvalSet(actor, id)
  const result = await write(
    `/* archiveEvalSet */ UPDATE eval_sets SET archived_at=CURRENT_TIMESTAMP WHERE id=$1 AND archived_at IS NULL`,
    [id],
  )
  assert(result.rowCount, 404, 'Eval set unavailable')
}

export async function editCase(
  actor: string,
  id: string,
  caseId: string,
  change: Omit<PlannedCase, 'id'> | null,
) {
  const set = await authorizeEvalSet(actor, id)
  assert(!set.archived_at, 404, 'Eval set unavailable')
  const result = await write(
    `/* editEvalCase */ UPDATE eval_cases SET priority=coalesce($3,priority),is_required=coalesce($4,is_required),
 archived_at=CASE WHEN $4::boolean IS NULL THEN CURRENT_TIMESTAMP END WHERE eval_set_id=$1 AND id=$2 AND archived_at IS NULL`,
    [id, caseId, change?.priority ?? null, change?.required ?? null],
  )
  assert(result.rowCount, 404, 'Eval case unavailable')
}

function isActivePromptConflict(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const pgError = error as { code?: string; constraint?: string }
  return (
    pgError.code === '23505' &&
    pgError.constraint === 'idx_classifier_prompt_versions__classifier_active'
  )
}

export async function promoteEvalPrompt(
  actor: string,
  id: string,
  runId: string,
  promptId: string,
) {
  const set = await authorizeEvalSet(actor, id)
  await using query = await beginTransaction()
  assert(set.administrator && !set.community_id && !set.archived_at, 403, 'Administrator required')
  const target = await query(
    `/* evaluatedPrompt */ SELECT p.id FROM classifiers c JOIN classifier_prompt_versions p ON p.classifier_id=c.id
 JOIN eval_run_arms a ON a.prompt_version_id=p.id JOIN eval_runs r ON r.id=a.eval_run_id
 WHERE c.id=$1 AND c.deleted_at IS NULL AND p.id=$2 AND p.deleted_at IS NULL AND p.activated_at IS NULL
 AND a.eval_set_id=$3 AND a.eval_run_id=$4 AND a.is_production_equivalent AND r.status='completed'`,
    [set.classifier_id, promptId, id, runId],
  )
  assert(target.rowCount, 409, 'Prompt cannot be promoted')
  await query(
    `/* retireEvalPrompt */ UPDATE classifier_prompt_versions SET deactivated_at=CURRENT_TIMESTAMP,updated_by_id=$2 WHERE classifier_id=$1 AND activated_at IS NOT NULL AND deactivated_at IS NULL AND deleted_at IS NULL`,
    [set.classifier_id, actor],
  )
  try {
    const activated = await query(
      `/* activateEvalPrompt */ UPDATE classifier_prompt_versions SET activated_at=CURRENT_TIMESTAMP,updated_by_id=$2 WHERE id=$1 AND activated_at IS NULL AND deactivated_at IS NULL AND deleted_at IS NULL`,
      [promptId, actor],
    )
    assert(activated.rowCount, 409, 'Prompt cannot be promoted')
  } catch (err) {
    if (isActivePromptConflict(err)) {
      throw createHttpError(409, 'Prompt cannot be promoted')
    }
    throw err
  }
  await query.commit()
}
